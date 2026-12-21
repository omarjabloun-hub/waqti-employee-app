/* Pointer: the home screen. One big button for the next action, today's
   shift, the running time, and today's punches with their sync status. */
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { Direction } from "../../../vendor/api-client/index.ts";
import { useLang } from "../../i18n/lang";
import { fmt, type Key } from "../../i18n/strings";
import { locateForPunch, type GeoResult } from "../../lib/location";
import { absMin, addDays, hhmm, mondayOf, tunisNow } from "../../lib/time";
import { net } from "../../offline/net";
import { confirmSeen, enqueue, newClientId, release, useOutbox, waitSettled } from "../../offline/outbox";
import { clockOffset } from "../../offline/serverClock";
import { buildEvents, summarize } from "../../offline/timeline";
import { useResource } from "../../state/resource";
import { useApi, useSession } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Icon } from "../../ui/icons";
import { Button, Card, Chip, Notice, Row, Screen, Sheet, Skeleton, Txt, ltr, useToast } from "../../ui/kit";
import { DataAge, SyncPanel } from "../../ui/sync";
import { radius, space, usePalette } from "../../ui/theme";

/** How long the screen waits for the server's answer before saying "saved on the phone". */
const ANSWER_WAIT_MS = 6_000;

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
  const { me, scope } = useSession();
  const { t, lang } = useLang();
  const toast = useToast();
  const now = useNowMinute();
  const today = now.date;
  const mon = mondayOf(today);
  const yesterday = addDays(today, -1);
  const prevMon = mondayOf(yesterday);

  const week = useResource(`week:${mon}`, () => api.myWeek(mon));
  const prevWeek = useResource(`week:${prevMon}`, () => (prevMon === mon ? api.myWeek(mon) : api.myWeek(prevMon)));
  const shifts = useResource(`clock:shifts:${today}`, () => api.myShifts({ from: yesterday, to: today }));
  const box = useOutbox();

  const [confirm, setConfirm] = useState<Direction | null>(null);
  const [busy, setBusy] = useState(false);
  const [geo, setGeo] = useState<GeoResult | "locating" | null>(null);

  const nowAbs = absMin(now.date, now.minute);

  // One list: the server's punches and the phone's queue, each punch once.
  const { events, confirmed } = useMemo(() => {
    const days = [...(prevWeek.data?.days ?? []), ...(week.data?.days ?? [])].filter((d) => d.date === today || d.date === yesterday);
    return buildEvents(days, box.items);
  }, [week.data, prevWeek.data, box.items, today, yesterday]);
  // Confirmed punches that the server's list now shows can leave the phone's queue.
  useEffect(() => {
    if (confirmed.length) confirmSeen(confirmed);
  }, [confirmed]);

  // The state follows pending punches too: offline, in → break → out works as usual.
  const { state, periodStart, shown, worked, breakAt, hasIn } = summarize(events, today, nowAbs);

  const shift = shifts.data?.find((s) => s.day === today) ?? shifts.data?.find((s) => s.day === yesterday && s.end_min > 1440 && now.minute + 1440 < s.end_min + 120);
  const devicesOnly = me?.tenant?.clock_mode === "devices";

  async function punch(direction: Direction) {
    if (!scope || busy) return;
    setBusy(true);
    const client_id = newClientId();
    // The phone's time at the tap. It is sent as it is at every attempt; the server corrects a wrong phone clock.
    const at = new Date().toISOString();
    // 1. Saved on the phone before anything else (position, network).
    let durable = true;
    try {
      ({ durable } = await enqueue(
        { scope, direction, client_id, occurred_at: at, device_at: at, clock_offset_ms: clockOffset() },
        { awaitingFix: true },
      ));
    } catch {
      durable = false;
    }
    setConfirm(null);
    if (!durable) toast(t("storage_write"), "danger");
    // 2. The position, then the punch may leave.
    setGeo("locating");
    const g = await locateForPunch();
    setGeo(g);
    await release(client_id, g.status === "ok" ? g.fix : undefined);
    // 3. Tell the employee what happened. Offline we do not make them wait.
    const q = net.online ? await waitSettled(client_id, ANSWER_WAIT_MS) : undefined;
    if (q?.status === "sent") {
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast(t(`saved_${direction}` as Key));
    } else if (q?.status === "refused") {
      // The reason is shown with the refused punch, below the buttons.
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (durable) {
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toast(t("saved_offline"), "info");
    }
    setBusy(false);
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
      <DataAge at={week.updatedAt} error={week.error} />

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
                label={t(hasIn ? "clock_in_again" : "clock_in")}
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

      <SyncPanel />
      {geo && geo !== "locating" && geo.status === "denied" && Platform.OS !== "web" && box.refused.some((q) => q.refusal?.code === "position_required") && (
        <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }}>
          <Txt v="small" w="semibold" tone="primary">{t("geo_settings")}</Txt>
        </Pressable>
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
              {e.sync === "pending" ? <Chip tone="warning" icon="sync" label={t("pending")} /> : <Chip tone="success" icon="check" label={t("synced")} />}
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
