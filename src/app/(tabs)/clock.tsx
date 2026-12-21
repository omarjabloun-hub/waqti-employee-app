/* Pointer: the home screen. One big button for the next action, today's
   shift, the running time, and today's punches with their sync status. */
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { Direction } from "../../../vendor/api-client/index.ts";
import { useLang } from "../../i18n/lang";
import { fmt, type Key } from "../../i18n/strings";
import { locateForPunch, type GeoResult } from "../../lib/location";
import { absMin, addDays, hhmm, mondayOf, tunisNow } from "../../lib/time";
import { net } from "../../offline/net";
import { LIVE_DEADLINE_MS, confirmSeen, enqueue, newClientId, release, toldSaved, useOutbox, waitSettled } from "../../offline/outbox";
import { clockOffset } from "../../offline/serverClock";
import { buildEvents, summarize, type Ev } from "../../offline/timeline";
import { uptimeNow } from "../../offline/uptime";
import { useResource } from "../../state/resource";
import { useApi, useSession } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Icon } from "../../ui/icons";
import { SlideToConfirm } from "../../ui/SlideToConfirm";
import { Button, Card, Chip, Notice, Row, Screen, Sheet, Skeleton, Txt, ltr, useToast } from "../../ui/kit";
import { DataAge, SyncPanel } from "../../ui/sync";
import { radius, space, usePalette } from "../../ui/theme";

/** How long the screen waits for the server's answer before saying "saved on the phone": a little more than the
    outbox gives a live send, so the outbox's own verdict normally comes first. */
const ANSWER_WAIT_MS = LIVE_DEADLINE_MS + 2_000;

/** What the server noted about a punch, in the employee's words. Flags without a line here are for the manager only. */
const FLAG_NOTES: Record<string, Key> = {
  clock_corrected: "flag_clock_corrected",
  offline: "flag_offline",
  sequence_conflict: "flag_sequence_conflict",
  outside_geofence: "flag_outside_geofence",
  position_missing: "flag_position_missing",
  position_imprecise: "flag_position_imprecise",
  position_mocked: "flag_position_mocked",
  self_service_disabled: "flag_self_service_disabled",
  week_approved: "flag_week_approved",
};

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
  // Correction requests: a punch the server keeps "to validate" leaves the list once its request is decided.
  const fixes = useResource("fixes", () => api.myFixRequests());
  const box = useOutbox();

  const [confirm, setConfirm] = useState<Direction | null>(null);
  const [busy, setBusy] = useState(false);
  // The guard against a double tap must not wait for a render: two taps can land in the same frame.
  const busyRef = useRef(false);
  const [geo, setGeo] = useState<GeoResult | "locating" | null>(null);

  const nowAbs = absMin(now.date, now.minute);

  // One list: the server's punches and the phone's queue, each punch once.
  const { events, confirmed } = useMemo(() => {
    const days = [...(prevWeek.data?.days ?? []), ...(week.data?.days ?? [])].filter((d) => d.date === today || d.date === yesterday);
    return buildEvents(days, box.items, { fixes: fixes.data });
    // `now` is here so that the estimated time of punches still on the phone follows the clock.
  }, [week.data, prevWeek.data, fixes.data, box.items, today, yesterday, now.minute]);
  // Confirmed punches that the server's list now shows can leave the phone's queue.
  useEffect(() => {
    if (confirmed.length) confirmSeen(confirmed);
  }, [confirmed]);

  // The state follows pending punches too: offline, in → break → out works as usual.
  const { state, periodStart, shown, worked, breakAt } = summarize(events, today, nowAbs);

  const shift = shifts.data?.find((s) => s.day === today) ?? shifts.data?.find((s) => s.day === yesterday && s.end_min > 1440 && now.minute + 1440 < s.end_min + 120);
  const devicesOnly = me?.tenant?.clock_mode === "devices";

  async function punch(direction: Direction) {
    if (!scope || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const client_id = newClientId();
      // The moment of the tap, on the phone's two clocks: the wall clock (sent as it is at every attempt; the
      // server corrects a wrong one) and the uptime clock (tells the server how long ago it was).
      const at = new Date().toISOString();
      const up = uptimeNow();
      // 1. Saved on the phone before anything else (position, network).
      let durable = true;
      try {
        ({ durable } = await enqueue(
          { scope, direction, client_id, occurred_at: at, device_at: at, clock_offset_ms: clockOffset(), mono_ms: up?.ms, boot_id: up?.boot },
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
      } else if (q?.status === "held") {
        // Recorded, but its time could not be believed: it is shown "to validate" with the reason.
        if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        toast(t("saved_held"), "warning");
      } else if (q?.status === "refused") {
        // The reason is shown with the refused punch, below the buttons; the screen reloads what the server has.
        if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } else {
        // From here on the employee has been told "saved, it will be sent": the punch is a queued one, never
        // again a live one that the server could refuse for its place in the sequence.
        toldSaved(client_id);
        if (durable) {
          if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          toast(t("saved_offline"), "info");
        }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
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
        void prevWeek.reload();
        void shifts.reload();
        void fixes.reload();
      }}
      refreshing={week.loading && !!week.data}
    >
      <Card style={{ gap: space.m, padding: space.xl }}>
        <Row>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt v="title" w="semibold">{`${t("hello")} ${first}`}</Txt>
            <Txt tone="textMuted">{fmt.longDate(today, lang)}</Txt>
          </View>
          {!devicesOnly && !loading && (
            <Chip
              tone={state === "out" ? "neutral" : state === "in" ? "success" : "warning"}
              icon={state === "out" ? "clock" : state === "in" ? "check" : "pause"}
              label={t(state === "out" ? "chip_out" : state === "in" ? "chip_in" : "chip_break")}
            />
          )}
        </Row>

        <View style={{ alignItems: "center", paddingVertical: space.m, gap: 2 }} accessibilityLiveRegion="polite">
          <Txt v="timer" w="semibold" num>{ltr(state === "out" ? hhmm(now.minute) : fmt.duration(worked, lang).replace(" h ", ":").replace(" س ", ":"))}</Txt>
          <Txt tone="textMuted" center>
            {state === "out"
              ? t("now_label")
              : `${t("worked_today")} · ${t(state === "in" ? "state_in" : "state_break")} ${ltr(hhmm((state === "break" && breakAt !== null ? breakAt : (periodStart?.minute ?? 0)) % 1440))}`}
          </Txt>
        </View>

        <View style={[styles.shiftRow, { backgroundColor: c.bg }]}>
          <Icon name="calendar" size={18} color={c.textMuted} />
          {shifts.data === undefined ? (
            <View style={{ flex: 1 }}><Skeleton h={20} /></View>
          ) : shift ? (
            <Txt v="small" style={{ flex: 1 }} num>
              {`${t("today_shift")} `}
              <Txt v="small" w="semibold" num>{ltr(`${hhmm(shift.start_min)} → ${hhmm(shift.end_min)}${shift.end_min > 1440 ? " (+1)" : ""}`)}</Txt>
              {shift.break_min > 0 ? ` · ${fmt.minutes(shift.break_min, lang)} ${t("break_min")}` : ""}
            </Txt>
          ) : (
            <Txt v="small" tone="textMuted" style={{ flex: 1 }}>{t("no_shift")}</Txt>
          )}
        </View>

        {devicesOnly ? (
          <Notice tone="info">{t("devices_only")}</Notice>
        ) : loading ? (
          <Skeleton h={64} />
        ) : state === "out" ? (
          <SlideToConfirm label={t("slide_in")} busy={busy} onConfirm={() => void punch("in")} onTap={() => setConfirm("in")} />
        ) : state === "in" ? (
          <>
            <SlideToConfirm label={t("slide_out")} tone="danger" busy={busy} onConfirm={() => void punch("out")} onTap={() => setConfirm("out")} />
            <Button kind="secondary" icon="pause" label={t("break_start")} onPress={() => setConfirm("break_start")} disabled={busy} />
          </>
        ) : (
          <SlideToConfirm label={t("slide_resume")} icon="play" busy={busy} onConfirm={() => void punch("break_end")} onTap={() => setConfirm("break_end")} />
        )}
        {!devicesOnly && <View style={{ alignItems: "center" }}><GeoChip geo={geo} /></View>}
      </Card>

      <DataAge at={week.updatedAt} error={week.error} />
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
          shown.map((e) => <PunchLine key={e.key} e={e} />)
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

/** One punch of the day: its time, what it was, and where it stands (sent, on the phone, to validate, blocked). */
function PunchLine({ e }: { e: Ev }) {
  const { t } = useLang();
  const notes = e.flags.map((f) => FLAG_NOTES[f]).filter((k): k is Key => !!k);
  const chip =
    e.sync === "sent" ? null
    : e.sync === "held" ? <Chip tone="warning" icon="alert" label={t("held")} />
    : e.sync === "blocked" ? <Chip tone="danger" icon="alert" label={t("blocked")} />
    : <Chip tone="warning" icon="sync" label={t("pending")} />;
  return (
    <View style={{ gap: space.xs, minHeight: 40, justifyContent: "center" }}>
      <Row gap={space.m}>
        <Txt w="semibold" num tone={e.sync === "held" ? "textMuted" : "text"} style={{ width: 56 }}>{ltr(hhmm(e.minute % 1440))}</Txt>
        <Txt tone={e.sync === "held" ? "textMuted" : "text"} style={{ flex: 1 }}>{e.direction ? t(`dir_${e.direction}` as Key) : "—"}</Txt>
        <Txt v="caption" tone="textMuted">{t(`src_${e.source}` as Key)}</Txt>
        {e.sync === "sent" && <Chip tone="success" icon="check" label={t("synced")} />}
      </Row>
      {(chip || notes.length > 0) && (
        <View style={{ paddingStart: 56 + space.m, gap: space.xs, alignItems: "flex-start" }}>
          {chip}
          {notes.length > 0 && <Txt v="caption" tone="textMuted">{notes.map((k) => t(k)).join(" · ")}</Txt>}
        </View>
      )}
    </View>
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
  shiftRow: { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.m },
});
