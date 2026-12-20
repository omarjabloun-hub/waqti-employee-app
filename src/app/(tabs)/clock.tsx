/* Pointer: the home screen. One big button for the next action, today's
   shift, the running time, and today's punches with their sync status. */
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { ApiError, type DayPunch, type Direction, type Punch } from "../../../vendor/api-client/index.ts";
import { errorText } from "../../api/errors";
import { useLang } from "../../i18n/lang";
import { fmt, type Key } from "../../i18n/strings";
import { locateForPunch, type GeoResult } from "../../lib/location";
import { absMin, addDays, hhmm, localOf, mondayOf, tunisNow } from "../../lib/time";
import { enqueue, isNetworkError, newClientId, useOutbox } from "../../offline/outbox";
import { invalidate, useResource } from "../../state/resource";
import { useApi, useSession } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Icon } from "../../ui/icons";
import { Button, Card, Chip, Notice, Row, Screen, Sheet, Skeleton, Txt, ltr, useToast } from "../../ui/kit";
import { radius, space, usePalette } from "../../ui/theme";

type Ev = { key: string; abs: number; date: string; minute: number; direction: Direction | null; source: DayPunch["source"]; sync: "sent" | "pending" | "failed"; error?: string };
type ClockState = "out" | "in" | "break";

const stateOf = (d: Direction | null | undefined): ClockState => (d === "in" || d === "break_end" ? "in" : d === "break_start" ? "break" : "out");

function useNowMinute() {
  const [now, setNow] = useState(() => tunisNow());
  useEffect(() => {
    const i = setInterval(() => setNow(tunisNow()), 15_000);
    return () => clearInterval(i);
  }, []);
  return now;
}

export default function ClockScreen() {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const c = usePalette();
  const toast = useToast();
  const now = useNowMinute();
  const today = now.date;
  const mon = mondayOf(today);
  const yesterday = addDays(today, -1);
  const prevMon = mondayOf(yesterday);

  const week = useResource(`week:${mon}`, () => api.myWeek(mon));
  const prevWeek = useResource(`week:${prevMon}`, () => (prevMon === mon ? api.myWeek(mon) : api.myWeek(prevMon)));
  const shifts = useResource(`clock:shifts:${today}`, () => api.myShifts({ from: yesterday, to: today }));
  const queue = useOutbox();

  const [confirm, setConfirm] = useState<Direction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geo, setGeo] = useState<GeoResult | "locating" | null>(null);

  const nowAbs = absMin(now.date, now.minute);

  const events: Ev[] = useMemo(() => {
    const days = [...(prevWeek.data?.days ?? []), ...(week.data?.days ?? [])].filter((d) => d.date === today || d.date === yesterday);
    const seen = new Set<string>();
    const out: Ev[] = [];
    for (const d of days)
      for (const p of d.punches) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        out.push({ key: p.id, abs: absMin(d.date, p.minute), date: d.date, minute: p.minute, direction: p.direction, source: p.source, sync: "sent" });
      }
    for (const q of queue) {
      const l = localOf(q.occurred_at);
      out.push({ key: q.client_id, abs: absMin(l.date, l.minute), date: l.date, minute: l.minute, direction: q.direction, source: "mobile", sync: q.status === "failed" ? "failed" : "pending", error: q.error });
    }
    return out.sort((a, b) => a.abs - b.abs);
  }, [week.data, prevWeek.data, queue, today, yesterday]);

  const recent = events.filter((e) => e.abs > nowAbs - 20 * 60 && e.sync !== "failed");
  const last = recent[recent.length - 1];
  const state = stateOf(last?.direction);
  const periodStart = state === "out" ? null : [...recent].reverse().find((e) => e.direction === "in");
  const shown = events.filter((e) => e.date === today || (periodStart && e.abs >= periodStart.abs) || e.sync === "failed");

  // Worked time in the current list (closed pairs minus clocked breaks, plus the open period).
  let worked = 0;
  let openAt: number | null = null;
  let breakAt: number | null = null;
  for (const e of shown.filter((x) => x.sync !== "failed")) {
    if (e.direction === "in") openAt = e.abs;
    else if (e.direction === "out" && openAt !== null) {
      worked += e.abs - openAt;
      openAt = null;
    } else if (e.direction === "break_start") breakAt = e.abs;
    else if (e.direction === "break_end" && breakAt !== null) {
      worked -= e.abs - breakAt;
      breakAt = null;
    }
  }
  if (openAt !== null) worked += nowAbs - openAt - (breakAt !== null ? nowAbs - breakAt : 0);

  const shift = shifts.data?.find((s) => s.day === today) ?? shifts.data?.find((s) => s.day === yesterday && s.end_min > 1440 && now.minute + 1440 < s.end_min + 120);
  const devicesOnly = me?.tenant?.clock_mode === "devices";

  async function punch(direction: Direction) {
    setBusy(true);
    setError(null);
    setGeo("locating");
    const g = await locateForPunch();
    setGeo(g);
    const fix = g.status === "ok" ? g.fix : undefined;
    const body = {
      direction,
      latitude: fix?.latitude,
      longitude: fix?.longitude,
      accuracy_m: fix?.accuracy_m,
      mocked: fix?.mocked,
      occurred_at: new Date().toISOString(),
      client_id: newClientId(),
    };
    try {
      await (api.clock as (b: Record<string, unknown>) => Promise<Punch>)(body);
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast(t(`saved_${direction}` as Key));
      invalidate("week:", "clock:");
    } catch (e) {
      if (isNetworkError(e)) {
        await enqueue(body);
        toast(t("saved_offline"), "warning");
      } else {
        if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(errorText(e, t));
        if (e instanceof ApiError && e.code === "self_service_disabled") invalidate("week:");
      }
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  const loading = !week.data && week.loading;
  const name = me?.email?.split("@")[0] ?? "";
  const first = week.data?.employee.first_name ?? name;

  return (
    <Screen
      title={t("tab_clock")}
      right={<HeaderActions />}
      onRefresh={() => {
        void week.reload();
        void shifts.reload();
      }}
      refreshing={week.loading && !!week.data}
    >
      <View style={{ gap: 2 }}>
        <Txt v="title" w="semibold">{`${t("hello")} ${first}`}</Txt>
        <Txt tone="textMuted">{fmt.longDate(today, lang)}</Txt>
      </View>

      <Card title={t("today_shift")}>
        {shifts.data === undefined ? (
          <Skeleton h={28} />
        ) : shift ? (
          <Row>
            <Txt v="title" w="semibold" num style={{ flex: 1 }}>
              {ltr(`${hhmm(shift.start_min)} → ${hhmm(shift.end_min)}`)}
              {shift.end_min > 1440 ? <Txt v="small" tone="textMuted">{` (+1)`}</Txt> : null}
            </Txt>
            {shift.break_min > 0 && <Chip label={`${fmt.minutes(shift.break_min, lang)} ${t("break_min")}`} />}
          </Row>
        ) : (
          <Txt tone="textMuted">{t("no_shift")}</Txt>
        )}
      </Card>

      {devicesOnly ? (
        <Notice tone="info">{t("devices_only")}</Notice>
      ) : (
        <View style={{ alignItems: "center", gap: space.l, paddingVertical: space.s }}>
          {state !== "out" && (
            <View style={{ alignItems: "center", gap: 2 }} accessibilityLiveRegion="polite">
            <Txt tone="textMuted">
              {`${t(state === "in" ? "state_in" : "state_break")} ${ltr(hhmm((state === "break" && breakAt !== null ? breakAt : (periodStart?.minute ?? 0)) % 1440))}`}
            </Txt>
            <Txt v="timer" w="bold" num>{ltr(fmt.duration(worked, lang).replace(" h ", ":").replace(" س ", ":"))}</Txt>
            <Txt v="caption" tone="textMuted">{t("worked_today")}</Txt>
          </View>
          )}

          {loading ? (
            <Skeleton h={200} />
          ) : state === "out" ? (
            <>
              <StartPanel
                label={t(shown.some((e) => e.direction === "in" && e.sync !== "failed") ? "clock_in_again" : "clock_in")}
                minute={now.minute}
                onPress={() => setConfirm("in")}
                disabled={busy}
              />
              {worked > 0 && (
                <Row style={{ alignSelf: "stretch" }}>
                  <Txt tone="textMuted" style={{ flex: 1 }}>{t("worked_today")}</Txt>
                  <Txt w="semibold" num>{ltr(fmt.duration(worked, lang))}</Txt>
                </Row>
              )}
            </>
          ) : state === "in" ? (
            <View style={{ flexDirection: "row", gap: space.m, alignSelf: "stretch" }}>
              <Button style={{ flex: 1 }} size="l" kind="secondary" icon="pause" label={t("break_start")} onPress={() => setConfirm("break_start")} disabled={busy} />
              <Button style={{ flex: 1 }} size="l" kind="danger" icon="logout" label={t("clock_out")} onPress={() => setConfirm("out")} disabled={busy} />
            </View>
          ) : (
            <View style={{ flexDirection: "row", gap: space.m, alignSelf: "stretch" }}>
              <Button style={{ flex: 1 }} size="l" icon="play" label={t("break_end")} onPress={() => setConfirm("break_end")} disabled={busy} />
            </View>
          )}

          <GeoChip geo={geo} />
        </View>
      )}

      {error && (
        <Notice
          tone="danger"
          action={
            geo && geo !== "locating" && geo.status === "denied" && Platform.OS !== "web" ? (
              <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="link">
                <Txt v="small" w="semibold" tone="primary">{t("geo_settings")}</Txt>
              </Pressable>
            ) : undefined
          }
        >
          {error}
        </Notice>
      )}

      <Card title={t("today_punches")}>
        {loading ? (
          <Skeleton h={48} />
        ) : shown.length === 0 ? (
          <Txt tone="textMuted">{t("no_punch")}</Txt>
        ) : (
          shown.map((e) => (
            <Row key={e.key} gap={space.m} style={{ minHeight: 40 }}>
              <Txt w="semibold" num style={{ width: 56 }}>{ltr(hhmm(e.minute % 1440))}</Txt>
              <Txt style={{ flex: 1 }}>{e.direction ? t(`dir_${e.direction}` as Key) : "—"}</Txt>
              <Txt v="caption" tone="textMuted">{t(`src_${e.source}` as Key)}</Txt>
              {e.sync === "pending" ? (
                <Chip tone="warning" icon="sync" label={t("pending")} />
              ) : e.sync === "failed" ? (
                <Chip tone="danger" icon="alert" label={t("failed")} />
              ) : (
                <Chip tone="success" icon="check" label={t("synced")} />
              )}
            </Row>
          ))
        )}
        <Txt v="caption" tone="textMuted">{t("geo_note")}</Txt>
      </Card>

      <Sheet open={confirm !== null} onClose={() => !busy && setConfirm(null)} title={confirm ? t(`confirm_${confirm}` as Key) + " " + ltr(hhmm(now.minute)) : ""}>
        <Txt tone="textMuted">{me?.tenant?.name ?? ""}</Txt>
        <Row gap={space.m}>
          <Button style={{ flex: 1 }} kind="ghost" label={t("cancel")} onPress={() => setConfirm(null)} disabled={busy} />
          <Button
            style={{ flex: 2 }}
            size="l"
            kind={confirm === "out" ? "danger" : "primary"}
            label={t("confirm")}
            busy={busy}
            onPress={() => confirm && void punch(confirm)}
          />
        </Row>
      </Sheet>
    </Screen>
  );
}

/** Off the clock: the current time, big, with one clear action under it.
    The whole panel is the tap target; a sheet still confirms. */
function StartPanel({ label, minute, onPress, disabled }: { label: string; minute: number; onPress: () => void; disabled?: boolean }) {
  const c = usePalette();
  const { t, rtl } = useLang();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={`${t("it_is")} ${hhmm(minute)}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.panel, { backgroundColor: pressed ? c.primaryPressed : c.primary, opacity: disabled ? 0.6 : 1 }]}
    >
      <View style={{ gap: 0 }}>
        <Txt v="small" style={{ color: c.onPrimary, opacity: 0.8 }}>{t("it_is")}</Txt>
        <Txt v="timer" w="bold" num style={{ color: c.onPrimary }}>{ltr(hhmm(minute))}</Txt>
      </View>
      <View style={[styles.go, { backgroundColor: c.onPrimary }]}>
        <Txt w="semibold" style={{ color: c.primary, flex: 1 }}>{label}</Txt>
        <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}>
          <Icon name="chevron" size={20} color={c.primary} strokeWidth={2.4} />
        </View>
      </View>
    </Pressable>
  );
}

function GeoChip({ geo }: { geo: GeoResult | "locating" | null }) {
  const { t } = useLang();
  if (!geo) return null;
  if (geo === "locating") return <Chip icon="pin" label={t("geo_locating")} />;
  if (geo.status === "ok") return <Chip tone="success" icon="pin" label={`${t("geo_ok")}${geo.fix.accuracy_m ? ` · ±${geo.fix.accuracy_m} m` : ""}`} />;
  return <Chip tone="warning" icon="pin" label={t(geo.status === "denied" ? "geo_denied" : "geo_unavailable")} />;
}

const styles = StyleSheet.create({
  panel: { alignSelf: "stretch", borderRadius: radius.l, padding: space.xl, gap: space.xl },
  go: { flexDirection: "row", alignItems: "center", minHeight: 56, borderRadius: radius.m, paddingHorizontal: space.l, gap: space.s },
});
