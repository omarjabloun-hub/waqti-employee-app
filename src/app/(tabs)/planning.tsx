/* Mon planning: my shifts week by week, night shifts shown as one block. */
import { useState } from "react";
import { View } from "react-native";
import { useLang } from "../../i18n/lang";
import { fmt } from "../../i18n/strings";
import { addDays, hhmm, mondayOf, tunisNow } from "../../lib/time";
import { useResource } from "../../state/resource";
import { useApi, useSession } from "../../state/session";
import { HeaderActions } from "../../ui/HeaderActions";
import { Card, Chip, Notice, Row, Screen, Segmented, Skeleton, Txt, ltr } from "../../ui/kit";
import { radius, space, usePalette } from "../../ui/theme";
import { DataAge } from "../../ui/sync";
import { errorText } from "../../api/errors";

export default function PlanningScreen() {
  const api = useApi();
  const { me } = useSession();
  const { t, lang } = useLang();
  const c = usePalette();
  const today = tunisNow().date;
  const [offset, setOffset] = useState<"0" | "1">("0");
  const from = addDays(mondayOf(today), Number(offset) * 7);
  const to = addDays(from, 6);
  const shifts = useResource(`plan:${from}`, () => api.myShifts({ from, to }));
  const leaves = useResource("leave:requests", () => api.leaveRequests({ employee_id: me?.employee_id ?? undefined }));
  const total = (shifts.data ?? []).reduce((a, s) => a + s.end_min - s.start_min - s.break_min, 0);

  return (
    <Screen title={t("plan_title")} right={<HeaderActions />} onRefresh={() => void shifts.reload()} refreshing={shifts.loading && !!shifts.data}>
      <Segmented value={offset} onChange={setOffset} options={[{ value: "0", label: t("this_week") }, { value: "1", label: t("next_week") }]} />
      <Row>
        <Txt tone="textMuted" style={{ flex: 1 }}>{`${t("week_of")} ${fmt.longDate(from, lang, false)}`}</Txt>
        {!!shifts.data?.length && <Txt v="small" w="semibold" num>{`${t("total_planned")} ${ltr(fmt.duration(total, lang))}`}</Txt>}
      </Row>
      <DataAge at={shifts.updatedAt} error={shifts.error} />
      {shifts.error && !shifts.data ? <Notice tone="danger">{errorText(shifts.error, t)}</Notice> : null}
      {!shifts.data ? (
        Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={64} />)
      ) : shifts.data.length === 0 ? (
        <Notice tone="info">{t("not_published")}</Notice>
      ) : (
        Array.from({ length: 7 }, (_, i) => {
          const day = addDays(from, i);
          const s = shifts.data!.find((x) => x.day === day);
          const leave = leaves.data?.find((l) => l.status === "approved" && l.start_date <= day && l.end_date >= day);
          const isToday = day === today;
          return (
            <Card key={day} style={[{ flexDirection: "row", alignItems: "center", gap: space.l }, isToday && { backgroundColor: c.primarySoft }]}>
              <View style={{ width: 52, alignItems: "center" }}>
                <Txt v="caption" tone={isToday ? "primary" : "textMuted"} w="semibold">{fmt.weekdayShort(day, lang).toUpperCase()}</Txt>
                <Txt v="title" w="semibold" num tone={isToday ? "primary" : "text"}>{String(Number(day.slice(8)))}</Txt>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                {leave ? (
                  <Chip tone="info" label={t("on_leave")} />
                ) : s ? (
                  <>
                    <Txt w="semibold" num>
                      {ltr(`${hhmm(s.start_min)} → ${hhmm(s.end_min)}`)}
                      {s.end_min > 1440 ? <Txt v="small" tone="textMuted">{` (+1 · ${t("next_day")})`}</Txt> : null}
                    </Txt>
                    <Txt v="small" tone="textMuted">
                      {[s.role, s.break_min ? `${fmt.minutes(s.break_min, lang)} ${t("break_min")}` : null].filter(Boolean).join(" · ")}
                    </Txt>
                  </>
                ) : (
                  <Txt tone="textMuted">{t("rest_day")}</Txt>
                )}
              </View>
              {isToday && <Chip tone="info" label={t("today")} />}
              {s && s.start_min >= 21 * 60 && <ShiftDot color="#3d3d9e" />}
              {s && s.start_min < 21 * 60 && <ShiftDot color={s.start_min < 12 * 60 ? "#f1c21b" : "#ff832b"} />}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

/** Morning / evening / night colour cue (always alongside the times, never alone). */
function ShiftDot({ color }: { color: string }) {
  return <View style={{ width: 10, height: 10, borderRadius: radius.round, backgroundColor: color }} />;
}
