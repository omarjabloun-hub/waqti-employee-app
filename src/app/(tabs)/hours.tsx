/* Mes heures: the week's timesheet as the time engine computed it, days to
   fix, and the "I forgot to clock" request. */
import { useState } from "react";
import { View } from "react-native";
import { ApiError, type DayView, type Direction } from "../../../vendor/api-client/index.ts";
import { errorText } from "../../api/errors";
import { useLang } from "../../i18n/lang";
import { fmt, type Key } from "../../i18n/strings";
import { addDays, hhmm, mondayOf, parseHHMM, tunisNow } from "../../lib/time";
import { useOnline } from "../../offline/net";
import { invalidate, useResource } from "../../state/resource";
import { useApi } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Button, Card, Chip, Divider, Field, Notice, Row, Screen, Segmented, Sheet, Skeleton, Txt, ltr, useToast, type Tone } from "../../ui/kit";
import { DataAge } from "../../ui/sync";
import { space } from "../../ui/theme";

export default function HoursScreen() {
  const api = useApi();
  const { t, lang } = useLang();
  const today = tunisNow().date;
  const [offset, setOffset] = useState<"0" | "-1">("0");
  const ws = addDays(mondayOf(today), Number(offset) * 7);
  const week = useResource(`week:${ws}`, () => api.myWeek(ws));
  const fixes = useResource("fixes", () => api.myFixRequests());
  const [fixDay, setFixDay] = useState<DayView | null>(null);

  const tot = week.data?.totals;
  const ot = tot?.overtime.reduce((a, [, m]) => a + m, 0) ?? 0;
  const days = (week.data?.days ?? []).filter((d) => d.date <= today);

  return (
    <Screen title={t("hours_title")} right={<HeaderActions />} onRefresh={() => void week.reload()} refreshing={week.loading && !!week.data}>
      <Segmented value={offset} onChange={setOffset} options={[{ value: "0", label: t("this_week") }, { value: "-1", label: t("prev_week") }]} />
      <DataAge at={week.updatedAt} error={week.error} />
      {week.error && !week.data ? <Notice tone="danger">{errorText(week.error, t)}</Notice> : null}
      {!tot ? (
        <Skeleton h={120} />
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.m }}>
            <Tile label={t("worked")} value={fmt.duration(tot.worked, lang)} big />
            <Tile label={t("overtime")} value={fmt.durationShort(ot, lang)} />
            <Tile label={t("late")} value={fmt.minutes(tot.late, lang)} tone={tot.late > 0 ? "warning" : undefined} />
            <Tile label={t("night")} value={fmt.durationShort(tot.night, lang)} />
          </View>
          {week.data?.status === "approved" && <Notice tone="success">{t("week_approved")}</Notice>}
          {tot.days_to_fix > 0 && <Notice tone="warning" title={`${tot.days_to_fix} ${t("to_fix")}`}>{t("missing_punch")}</Notice>}
        </>
      )}

      {days.length > 0 && (
        <Card>
          {[...days].reverse().map((d, i) => (
            <View key={d.date} style={{ gap: space.xs }}>
              {i > 0 && <Divider />}
              <Row style={{ paddingTop: space.s }}>
                <Txt w="semibold" style={{ flex: 1 }}>{fmt.longDate(d.date, lang)}</Txt>
                <Txt w="semibold" num>{fmt.duration(d.worked, lang)}</Txt>
              </Row>
              <Row style={{ flexWrap: "wrap" }}>
                {d.punches.length > 0 ? (
                  <Txt v="small" tone="textMuted" num style={{ flex: 1 }}>
                    {ltr(d.punches.map((p) => `${hhmm(p.minute % 1440)}${p.direction === "in" ? "↘" : p.direction === "out" ? "↗" : "·"}`).join("  "))}
                  </Txt>
                ) : (
                  <Txt v="small" tone="textMuted" style={{ flex: 1 }}>{d.leave ? t("on_leave") : d.holiday ? t("holiday") : d.shift ? (d.absent ? t("absent") : "—") : t("rest_day")}</Txt>
                )}
                {d.late > 0 && <Chip tone="warning" label={`${t("late")} ${fmt.minutes(d.late, lang)}`} />}
              </Row>
              {d.needs_fix && (
                <Row style={{ paddingBottom: space.s }}>
                  <Chip tone="danger" icon="alert" label={t("missing_punch")} />
                  <View style={{ flex: 1 }} />
                  <Button kind="ghost" label={t("report_missing")} onPress={() => setFixDay(d)} />
                </Row>
              )}
            </View>
          ))}
        </Card>
      )}

      {!!fixes.data?.length && (
        <Card title={t("my_fixes")}>
          {fixes.data.slice(0, 6).map((f) => (
            <Row key={f.id} style={{ minHeight: 40 }}>
              <Txt v="small" style={{ flex: 1 }}>
                {`${fmt.longDate(f.day, lang, false)} · ${ltr(hhmm(f.minute))} · ${f.direction ? t(`dir_${f.direction}` as Key) : ""}`}
              </Txt>
              <Chip tone={f.status === "approved" ? "success" : f.status === "rejected" ? "danger" : f.status === "pending" ? "warning" : "neutral"} label={t(`st_${f.status}` as Key)} />
            </Row>
          ))}
        </Card>
      )}

      <FixSheet day={fixDay} onClose={() => setFixDay(null)} onSent={() => {
        setFixDay(null);
        invalidate("fixes", "week:");
      }} />
    </Screen>
  );
}

function Tile({ label, value, big, tone }: { label: string; value: string; big?: boolean; tone?: Tone }) {
  return (
    <Card style={{ flexBasis: big ? "100%" : "30%", flexGrow: 1, gap: 2 }}>
      <Txt v="caption" tone="textMuted">{label}</Txt>
      <Txt v={big ? "h1" : "title"} w="semibold" num numberOfLines={1} tone={tone === "warning" ? "warning" : "text"}>{value}</Txt>
    </Card>
  );
}

function FixSheet({ day, onClose, onSent }: { day: DayView | null; onClose: () => void; onSent: () => void }) {
  const api = useApi();
  const { t, lang } = useLang();
  const toast = useToast();
  const missingOut = day?.anomalies.some((a) => "MissingOut" in a);
  const [dir, setDir] = useState<Direction>("out");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const online = useOnline();
  if (day && key !== day.date) {
    setKey(day.date);
    setDir(missingOut ? "out" : "in");
    setTime(day.shift ? hhmm(missingOut ? day.shift.end_min : day.shift.start_min) : "");
    setReason("");
    setErr(null);
  }
  async function send() {
    if (!day) return;
    const m = parseHHMM(time);
    if (m === null) return setErr(t("invalid_time"));
    if (!reason.trim()) return setErr(t("reason_required"));
    setBusy(true);
    try {
      await api.requestFix({ date: day.date, time: hhmm(m), direction: dir, reason: reason.trim() });
      toast(t("fix_sent"));
      onSent();
    } catch (e) {
      // The form keeps what was typed. Without an answer the request may have arrived: check the list first.
      setErr(e instanceof ApiError ? errorText(e, t) : t("maybe_sent"));
      if (!(e instanceof ApiError)) invalidate("fixes");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={!!day} onClose={onClose} title={t("fix_title")}>
      {day && <Txt w="semibold">{fmt.longDate(day.date, lang)}</Txt>}
      <Segmented<Direction> value={dir} onChange={setDir} options={(["in", "out", "break_start", "break_end"] as Direction[]).map((d) => ({ value: d, label: t(`dir_${d}` as Key) }))} />
      <Field label={t("fix_time")} value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" placeholder="17:00" maxLength={5} />
      <Field label={t("fix_reason")} value={reason} onChangeText={setReason} placeholder={t("fix_reason_ph")} multiline maxLength={300} />
      {err && <Notice tone="danger">{err}</Notice>}
      {!online && <Notice tone="warning">{t("offline_needed")}</Notice>}
      <Button size="l" label={t("send")} busy={busy} disabled={!online} onPress={() => void send()} />
    </Sheet>
  );
}
