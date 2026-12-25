/* Mon planning: my shifts week by week, night shifts shown as one block. The
   later in the day a shift starts, the darker its block. */
import { useState } from "react";
import { View } from "react-native";
import { errorText } from "../api/errors";
import { useLang } from "../i18n/lang";
import { news } from "../i18n/news";
import { fmt, type Key } from "../i18n/strings";
import { absMin, addDays, hhmm, mondayOf, tunisNow } from "../lib/time";
import { useResource } from "../state/resource";
import { useApi, useSession } from "../state/session";
import { DayCell } from "../ui/days";
import { Block, Head, Notice, Skeleton, Tabs, ltr, shiftKind } from "../ui/kit";
import { DataAge } from "../ui/sync";

export default function PlanningScreen() {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const now = tunisNow();
  const today = now.date;
  const [offset, setOffset] = useState<"0" | "1">("0");
  const from = addDays(mondayOf(today), Number(offset) * 7);
  const to = addDays(from, 6);
  const shifts = useResource(`plan:${from}`, () => api.myShifts({ from, to }));
  const leaves = useResource("leave:requests", () => api.leaveRequests({ employee_id: me?.employee_id ?? undefined }));
  const total = (shifts.data ?? []).reduce((a, s) => a + s.end_min - s.start_min - s.break_min, 0);
  const off = (day: string) => leaves.data?.find((l) => l.status === "approved" && l.start_date <= day && l.end_date >= day);

  // The news: the shift going on or the next one, of the week on screen.
  const next = [...(shifts.data ?? [])].sort((a, b) => absMin(a.day, a.start_min) - absMin(b.day, b.start_min)).find((s) => absMin(s.day, s.end_min) > absMin(today, now.minute) && !off(s.day));
  const title = !shifts.data
    ? t("plan_title")
    : next
      ? news.nextShift(next.day === today ? 0 : next.day === addDays(today, 1) ? 1 : fmt.weekday(next.day, lang), ltr(hhmm(next.start_min)), ltr(hhmm(next.end_min)), lang)
      : shifts.data.length
        ? news.weekDone(lang)
        : news.noShift(lang);

  return (
    <>
      <Head icon="planning" title={title} sub={`${t("week_of")} ${fmt.longDate(from, lang, false)}${total > 0 ? ` · ${t("total_planned")} ${fmt.duration(total, lang)}` : ""}`} />
      <Tabs value={offset} onChange={setOffset} options={[{ value: "0", label: t("this_week") }, { value: "1", label: t("next_week") }]} />
      <DataAge at={shifts.updatedAt} error={shifts.error} />
      {shifts.error && !shifts.data ? <Notice tone="danger">{errorText(shifts.error, t)}</Notice> : null}
      {!shifts.data ? (
        <View style={{ gap: 4 }}>{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} h={48} />)}</View>
      ) : shifts.data.length === 0 ? (
        <Notice tone="info" icon="calendar">{t("not_published")}</Notice>
      ) : (
        <View style={{ gap: 4 }}>
          {Array.from({ length: 7 }, (_, i) => {
            const day = addDays(from, i);
            const mine = shifts.data!.filter((x) => x.day === day);
            const leave = off(day);
            return (
              <View key={day} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <DayCell day={day} today={day === today} />
                <View style={{ flex: 1, gap: 4 }}>
                  {leave ? (
                    <Block kind="leave" title={t("on_leave")} />
                  ) : mine.length ? (
                    mine.map((s) => (
                      <Block
                        key={s.id}
                        kind={shiftKind(s.start_min)}
                        title={ltr(`${hhmm(s.start_min)}–${hhmm(s.end_min)}`)}
                        sub={[s.role, s.break_min ? `${t("break_min")} ${fmt.minutes(s.break_min, lang)}` : null].filter(Boolean).join(" · ")}
                        end={t(`kind_${shiftKind(s.start_min)}` as Key)}
                      />
                    ))
                  ) : (
                    <Block kind="rest" title={t("rest_day")} />
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}
