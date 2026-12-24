/* Pointer: the first part of the page. The clock (the logo, with you at the
   table once you are in), the running time, today's shift, one slider for the
   next action, and today's punches with their sync status. */
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, View, useWindowDimensions } from "react-native";
import type { Direction } from "../../vendor/api-client/index.ts";
import { useLang } from "../i18n/lang";
import { fmt, type Key } from "../i18n/strings";
import { locateForPunch, type GeoResult } from "../lib/location";
import { absMin, addDays, hhmm, mondayOf, tunisNow } from "../lib/time";
import { net } from "../offline/net";
import { LIVE_DEADLINE_MS, confirmSeen, enqueue, newClientId, release, toldSaved, useOutbox, waitSettled } from "../offline/outbox";
import { clockOffset } from "../offline/serverClock";
import { buildEvents, summarize, type Ev } from "../offline/timeline";
import { uptimeNow } from "../offline/uptime";
import { useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { Icon, type IconName } from "../ui/icons";
import { Piece } from "../ui/Flow";
import { SlideToConfirm } from "../ui/SlideToConfirm";
import { TableClock, type Seat } from "../ui/TableClock";
import { Block, Button, Group, Line, Notice, Num, Row, Sheet, Skeleton, Tag, Txt, ltr, shiftKind, useToast, type Tone } from "../ui/kit";
import { DataAge, SyncProblems, SyncWaiting, useNeedsLogin, useWaiting } from "../ui/sync";
import { space, usePalette } from "../ui/theme";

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
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  // Moved by the thumb on the slider; the person at the table moves with it.
  const slide = useRef(new Animated.Value(0)).current;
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
  const waiting = useWaiting();
  const needsLogin = useNeedsLogin();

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
  const { state, periodStart, shown, worked, breakAt, hasIn } = summarize(events, today, nowAbs);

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
  const seat: Seat = state === "in" ? "in" : state === "break" ? "break" : hasIn ? "done" : "ready";
  const since = ltr(hhmm((state === "break" && breakAt !== null ? breakAt : (periodStart?.minute ?? 0)) % 1440));
  // The slider stays above the fold on small phones: the clock gives way first.
  const dial = Math.round(Math.min(196, Math.max(104, Math.min(width * 0.5, height * 0.23 - (height < 700 ? 24 : 0)))));

  // Two pieces, so that today's punches hold their place. What comes and goes with the network is said under them.
  return (
    <>
      <Piece n={0} style={{ paddingBottom: 0 }}>
        <View style={{ alignItems: "center", gap: height < 700 ? space.m : space.l }}>
          <View style={{ alignItems: "center", gap: 2 }}>
            <Txt v="h1" center accessibilityRole="header">{`${t("hello")} ${first}`}</Txt>
            <Txt v="small" tone="ink2" center>{fmt.longDate(today, lang)}</Txt>
          </View>

          <TableClock minute={now.minute} seat={devicesOnly && !hasIn ? "ready" : seat} slide={slide} size={dial} />

          <View style={{ alignItems: "center", gap: 6 }} accessibilityLiveRegion="polite">
            <Num size={height < 700 ? 52 : 60} fit>{seat === "ready" ? ltr(hhmm(now.minute)) : fmt.duration(worked, lang)}</Num>
            <Row gap={7} style={{ justifyContent: "center", flexWrap: "wrap" }}>
              {seat === "in" && <Icon name="check" size={18} />}
              {seat === "break" && <Icon name="pause" size={18} />}
              <Txt tone="ink2" center>
                {seat === "ready" ? t("now_label") : seat === "done" ? `${t("worked_today")} · ${t("day_done")}` : `${t("worked_today")} · ${t(seat === "in" ? "state_in" : "state_break")} ${since}`}
              </Txt>
            </Row>
          </View>

          <View style={{ alignSelf: "stretch", gap: space.s }}>
            {shifts.data === undefined ? (
              <Skeleton h={48} />
            ) : shift ? (
              <Block
                kind={shiftKind(shift.start_min)}
                title={ltr(`${hhmm(shift.start_min)}–${hhmm(shift.end_min)}`)}
                sub={[shift.end_min > 1440 ? t("ends_next_day") : null, shift.break_min > 0 ? `${t("break_min")} ${fmt.minutes(shift.break_min, lang)}` : null].filter(Boolean).join(" · ")}
                end={t("today_shift")}
              />
            ) : (
              <Block kind="rest" title={t("no_shift")} />
            )}

            {devicesOnly ? (
              <Notice tone="info" icon="kiosk">{t("devices_only")}</Notice>
            ) : loading ? (
              <Skeleton h={64} />
            ) : state === "out" ? (
              <SlideToConfirm key="in" label={t("slide_in")} icon="in" value={slide} busy={busy} onConfirm={() => void punch("in")} onTap={() => setConfirm("in")} />
            ) : state === "in" ? (
              <>
                <SlideToConfirm key="out" label={t("slide_out")} icon="out" tone="night" value={slide} busy={busy} onConfirm={() => void punch("out")} onTap={() => setConfirm("out")} />
                <Button kind="frame" icon="pause" label={t("break_start")} onPress={() => setConfirm("break_start")} disabled={busy} />
              </>
            ) : (
              <SlideToConfirm key="resume" label={t("slide_resume")} icon="resume" value={slide} busy={busy} onConfirm={() => void punch("break_end")} onTap={() => setConfirm("break_end")} />
            )}
            {!devicesOnly && <GeoLine geo={geo} />}
          </View>
        </View>

        <SyncProblems />
        {geo && geo !== "locating" && geo.status === "denied" && Platform.OS !== "web" && box.refused.some((q) => q.refusal?.code === "position_required") && (
          <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }}>
            <Txt v="small" w="bold" tone="blueText">{t("geo_settings")}</Txt>
          </Pressable>
        )}

      </Piece>

      <Piece n={1} style={{ paddingTop: space.xl }}>
        <Group title={t("today_punches")}>
          {loading ? (
            <Skeleton h={56} />
          ) : shown.length === 0 ? (
            <Line first>
              <Row gap={12}>
                <Icon name="history" size={20} />
                <Txt v="small" tone="ink2" style={{ flex: 1 }}>{t("no_punch")}</Txt>
              </Row>
            </Line>
          ) : (
            shown.map((e, i) => <PunchLine key={e.key} e={e} first={i === 0} />)
          )}
          <Row gap={8} style={{ paddingTop: 10, alignItems: "flex-start" }}>
            <Icon name="place" size={16} />
            <Txt v="caption" tone="ink2" style={{ flex: 1 }}>{t("geo_note")}</Txt>
          </Row>
        </Group>
        {waiting && !needsLogin && <SyncWaiting />}
        <DataAge at={week.updatedAt} error={week.error} />
      </Piece>

      <Sheet open={confirm !== null} onClose={() => !busy && setConfirm(null)} icon={confirm ? DIR_ICON[confirm] : undefined} title={confirm ? t(`confirm_${confirm}` as Key) + " " + ltr(hhmm(now.minute)) : ""}>
        {me?.tenant?.name ? <Txt tone="ink2">{me.tenant.name}</Txt> : null}
        <Row gap={space.s}>
          <Button style={{ flex: 1 }} size="l" kind="frame" label={t("cancel")} onPress={() => setConfirm(null)} disabled={busy} />
          <Button style={{ flex: 2 }} size="l" label={t("confirm")} busy={busy} onPress={() => confirm && void punch(confirm)} />
        </Row>
      </Sheet>
    </>
  );
}

const DIR_ICON: Record<Direction, IconName> = { in: "in", out: "out", break_start: "pause", break_end: "resume" };

/** One punch of the day: its time, what it was, and where it stands (sent, on the phone, to validate, blocked). */
function PunchLine({ e, first }: { e: Ev; first?: boolean }) {
  const { t } = useLang();
  const notes = e.flags.map((f) => FLAG_NOTES[f]).filter((k): k is Key => !!k);
  const [tone, icon, word]: [Tone, IconName, Key] =
    e.sync === "sent" ? ["success", "check", "synced"] : e.sync === "held" ? ["warning", "alert", "held"] : e.sync === "blocked" ? ["danger", "alert", "blocked"] : ["warning", "phone", "pending"];
  const soft = e.sync === "held" ? "ink2" : "ink";
  // A long state ("à valider par votre responsable") goes under the line, a short one at its end.
  const tag = <Tag tone={tone} icon={icon} label={t(word)} />;
  const short = e.sync === "sent" || e.sync === "blocked";
  return (
    <Line first={first}>
      <Row gap={12}>
        <Icon name={e.direction ? DIR_ICON[e.direction] : "badge"} size={22} />
        <Num size={18} tone={soft} style={{ minWidth: 58 }}>{ltr(hhmm(e.minute % 1440))}</Num>
        <View style={{ flex: 1 }}>
          <Txt w="semibold" tone={soft} style={{ lineHeight: 21 }}>{e.direction ? t(`dir_${e.direction}` as Key) : "—"}</Txt>
          <Txt v="caption" tone="ink2">{t(`src_${e.source}` as Key)}</Txt>
        </View>
        {short && tag}
      </Row>
      {(!short || notes.length > 0) && (
        <View style={{ paddingStart: 34, paddingTop: 6, gap: 4, alignItems: "flex-start" }}>
          {!short && tag}
          {notes.length > 0 && <Txt v="caption" tone="ink2">{notes.map((k) => t(k)).join(" · ")}</Txt>}
        </View>
      )}
    </Line>
  );
}

/** Where the phone stands with the position of the last punch. */
function GeoLine({ geo }: { geo: GeoResult | "locating" | null }) {
  const { t } = useLang();
  const c = usePalette();
  if (!geo) return null;
  const ok = geo !== "locating" && geo.status === "ok";
  const text = geo === "locating" ? t("geo_locating") : geo.status === "ok" ? `${t("geo_ok")}${geo.fix.accuracy_m ? ` · ${ltr(`±${geo.fix.accuracy_m} m`)}` : ""}` : t(geo.status === "denied" ? "geo_denied" : "geo_unavailable");
  return (
    <Row gap={8} style={{ justifyContent: "center", paddingTop: 4 }}>
      <Icon name="place" size={17} solid={geo === "locating" ? c.line2 : ok ? c.green : c.amber} />
      <Txt v="caption" w="semibold" tone="ink2" style={{ flexShrink: 1 }}>{text}</Txt>
    </Row>
  );
}
