/* Mes heures: the week's timesheet as the time engine computed it, days to
   fix, and the "I forgot to clock" request. */
import { useState } from "react";
import { View } from "react-native";
import { ApiError, type DayView, type Direction } from "../../vendor/api-client/index.ts";
import { errorText } from "../api/errors";
import { useLang } from "../i18n/lang";
import { news } from "../i18n/news";
import { fmt, type Key } from "../i18n/strings";
import { bandAxis } from "../lib/band";
import { addDays, hhmm, mondayOf, parseHHMM, tunisNow } from "../lib/time";
import { useOnline } from "../offline/net";
import { invalidate, useResource } from "../state/resource";
import { useApi } from "../state/session";
import { DayBand, DayCell, Legend } from "../ui/days";
import { Icon, type IconName } from "../ui/icons";
import { Button, Field, Group, Head, Line, Notice, Num, Pick, Row, Sheet, Skeleton, Tabs, Tag, Txt, ltr, useToast } from "../ui/kit";
import { DataAge } from "../ui/sync";
import { usePalette } from "../ui/theme";

export default function HoursScreen() {
  const api = useApi();
  const { t, lang } = useLang();
  const c = usePalette();
  const now = tunisNow();
  const today = now.date;
  const [offset, setOffset] = useState<"0" | "-1">("0");
  const ws = addDays(mondayOf(today), Number(offset) * 7);
  const week = useResource(`week:${ws}`, () => api.myWeek(ws));
  const fixes = useResource("fixes", () => api.myFixRequests());
  const [fixDay, setFixDay] = useState<DayView | null>(null);

  const tot = week.data?.totals;
  const ot = tot?.overtime.reduce((a, [, m]) => a + m, 0) ?? 0;
  const days = (week.data?.days ?? []).filter((d) => d.date <= today);
  const axis = bandAxis(days, now);
  const toFix = tot?.days_to_fix ?? 0;
  const title = !tot ? t("hours_title") : toFix > 0 ? news.daysToFix(toFix, lang) : news.workedWeek(fmt.duration(tot.worked, lang), offset === "-1", lang);

  return (
    <>
      <Head icon="history" title={title} sub={`${t("week_of")} ${fmt.longDate(ws, lang, false)}`} />
      <Tabs value={offset} onChange={setOffset} options={[{ value: "0", label: t("this_week") }, { value: "-1", label: t("prev_week") }]} />
      <DataAge at={week.updatedAt} error={week.error} />
      {week.error && !week.data ? <Notice tone="danger">{errorText(week.error, t)}</Notice> : null}
      {!tot ? (
        <Skeleton h={120} />
      ) : (
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 12 }}>
            <Num size={48}>{fmt.duration(tot.worked, lang)}</Num>
            <Txt tone="ink2">{t("worked").toLowerCase()}</Txt>
          </View>
          <View style={{ flexDirection: "row", borderWidth: 1, borderColor: c.line }}>
            <Figure icon="overtime" label={t("overtime")} value={fmt.durationShort(ot, lang)} />
            <Figure icon="late" label={t("late")} value={fmt.minutes(tot.late, lang)} warn={tot.late > 0} line />
            <Figure icon="night" label={t("night")} value={fmt.durationShort(tot.night, lang)} line />
          </View>
          {week.data?.status === "approved" && <Notice tone="success">{t("week_approved")}</Notice>}
        </View>
      )}

      {days.length > 0 && (
        <View style={{ gap: 10 }}>
          <Legend
            items={[
              { mark: <View style={{ width: 16, height: 8, backgroundColor: c.blue }} />, label: t("worked") },
              { mark: <View style={{ width: 16, height: 14, backgroundColor: c.tile }} />, label: t("total_planned") },
              ...(toFix > 0 ? [{ mark: <View style={{ width: 16, height: 12, borderWidth: 1.5, borderStyle: "dashed", borderColor: c.red }} />, label: t("missing_punch") }] : []),
            ]}
          />
          <View>
            {[...days].reverse().map((d, i) => (
              <Line key={d.date} first={i === 0}>
                <Row gap={10}>
                  <DayCell day={d.date} today={d.date === today} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <Row gap={8}>
                      {d.punches.length > 0 ? (
                        <Num size={14} style={{ flex: 1 }}>{ltr(span(d))}</Num>
                      ) : (
                        <Txt v="small" tone="ink2" style={{ flex: 1 }}>{d.leave ? t("on_leave") : d.holiday ? t("holiday") : d.shift ? t(d.absent ? "absent" : "no_punch") : t("rest_day")}</Txt>
                      )}
                      {(d.worked > 0 || d.punches.length > 0) && <Num size={16}>{fmt.duration(d.worked, lang)}</Num>}
                    </Row>
                    {(d.punches.length > 0 || d.shift) && <DayBand d={d} axis={axis} now={now} />}
                  </View>
                </Row>
                {(d.late > 0 || d.needs_fix) && (
                  <Row gap={8} style={{ paddingTop: 8, flexWrap: "wrap", justifyContent: "space-between" }}>
                    {d.needs_fix ? <Tag tone="danger" icon="forgot" label={t("missing_punch")} /> : <Tag tone="warning" icon="late" label={`${t("late_one")} ${fmt.minutes(d.late, lang)}`} />}
                    {d.needs_fix && <Button kind="frame" size="s" icon="edit" label={t("report_missing")} onPress={() => setFixDay(d)} />}
                  </Row>
                )}
              </Line>
            ))}
          </View>
        </View>
      )}

      {!!fixes.data?.length && (
        <Group title={t("my_fixes")}>
          {fixes.data.slice(0, 6).map((f, i) => (
            <Line key={f.id} first={i === 0}>
              <Row gap={12}>
                <Icon name="edit" size={20} />
                <View style={{ flex: 1 }}>
                  <Txt w="semibold">{fmt.longDate(f.day, lang, false)}</Txt>
                  <Txt v="small" tone="ink2">{`${ltr(hhmm(f.minute))}${f.direction ? ` · ${t(`dir_${f.direction}` as Key)}` : ""}`}</Txt>
                </View>
                <Status status={f.status} />
              </Row>
            </Line>
          ))}
        </Group>
      )}

      <FixSheet day={fixDay} onClose={() => setFixDay(null)} onSent={() => {
        setFixDay(null);
        invalidate("fixes", "week:");
      }} />
    </>
  );
}

/** The day's punches as spans: "08:03–12:33  13:28–17:04", an open end as "14:01–". */
function span(d: DayView): string {
  let out = "";
  d.punches.forEach((p, i) => {
    const starts = p.direction === "in" || p.direction === "break_end";
    const before = d.punches[i - 1];
    const wasOpen = before && (before.direction === "in" || before.direction === "break_end");
    out += (i === 0 ? "" : !starts && wasOpen ? "–" : "  ") + hhmm(p.minute % 1440);
  });
  const last = d.punches[d.punches.length - 1];
  return last.direction === "in" || last.direction === "break_end" ? `${out}–` : out;
}

/** Where a request stands. */
export function Status({ status }: { status: string }) {
  const { t } = useLang();
  const [tone, icon] = status === "approved" ? (["success", "check"] as const) : status === "rejected" ? (["danger", "close"] as const) : status === "pending" ? (["warning", "late"] as const) : (["neutral", "undo"] as const);
  return <Tag tone={tone} icon={icon} label={t(`st_${status}` as Key)} />;
}

function Figure({ icon, label, value, warn, line }: { icon: IconName; label: string; value: string; warn?: boolean; line?: boolean }) {
  const c = usePalette();
  return (
    <View style={{ flex: 1, padding: 12, gap: 6, borderStartWidth: line ? 1 : 0, borderColor: c.line }}>
      <Icon name={icon} size={20} color={c.ink} solid={warn ? c.amber : c.blueText} />
      <View>
        <Num size={18}>{value}</Num>
        <Txt v="caption" tone="ink2" numberOfLines={1}>{label}</Txt>
      </View>
    </View>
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
    <Sheet open={!!day} onClose={onClose} title={t("fix_title")} icon="forgot">
      {day && (
        <Row gap={8} style={{ flexWrap: "wrap" }}>
          <Txt w="bold">{fmt.longDate(day.date, lang)}</Txt>
          {day.punches.length > 0 && <Num size={15} tone="ink2">{ltr(span(day))}</Num>}
        </Row>
      )}
      <Pick<Direction> value={dir} onChange={setDir} options={([["in", "in"], ["out", "out"], ["break_start", "pause"], ["break_end", "resume"]] as [Direction, IconName][]).map(([d, icon]) => ({ value: d, icon, label: t(`dir_${d}` as Key) }))} />
      <Field icon="today" label={t("fix_time")} value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" placeholder="17:00" maxLength={5} />
      <Field label={t("fix_reason")} value={reason} onChangeText={setReason} placeholder={t("fix_reason_ph")} multiline maxLength={300} />
      {err && <Notice tone="danger">{err}</Notice>}
      {!online && <Notice tone="warning" icon="offline">{t("offline_needed")}</Notice>}
      <Button size="l" icon="publish" label={t("send")} busy={busy} disabled={!online} onPress={() => void send()} />
    </Sheet>
  );
}
