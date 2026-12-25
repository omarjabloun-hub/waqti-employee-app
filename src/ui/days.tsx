/* The parts that show days: the date at the start of a line, a day as a band of
   time, a month. A square is a time, a circle is a person. */
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { DayView } from "../../vendor/api-client/index.ts";
import { useLang } from "../i18n/lang";
import { fmt } from "../i18n/strings";
import { bandOf, type Now, type Span } from "../lib/band";
import { addDays, mondayOf } from "../lib/time";
import { FONT } from "./fonts";
import { Icon } from "./icons";
import { Num, Row, Txt } from "./kit";
import { usePalette } from "./theme";

/** Weekday and day of the month; today is a blue square. */
export function DayCell({ day, today }: { day: string; today: boolean }) {
  const { lang } = useLang();
  const c = usePalette();
  return (
    <Row gap={6} style={{ width: lang === "ar" ? 96 : 70 }}>
      <Txt v="caption" w={today ? "bold" : "regular"} tone={today ? "blueText" : "ink2"} style={{ flex: 1 }} numberOfLines={1}>{lang === "fr" ? cap(fmt.weekdayShort(day, lang)) : fmt.weekdayShort(day, lang)}</Txt>
      <View style={{ width: 32, height: 30, alignItems: "center", justifyContent: "center", backgroundColor: today ? c.blue : "transparent" }}>
        <Num size={15} color={today ? c.white : c.ink}>{String(Number(day.slice(8)))}</Num>
      </View>
    </Row>
  );
}
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function DayBand({ d, axis, now }: { d: DayView; axis: Span; now?: Now }) {
  const c = usePalette();
  const { planned, worked, open } = bandOf(d, now);
  const at = ([a, b]: Span) => ({ position: "absolute" as const, start: `${((a - axis[0]) / (axis[1] - axis[0])) * 100}%` as const, width: `${((b - a) / (axis[1] - axis[0])) * 100}%` as const });
  return (
    <View style={{ height: 14 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: "absolute", start: 0, end: 0, top: 6, height: 1, backgroundColor: c.line }} />
      {planned && <View style={[at(planned), { top: 0, bottom: 0, backgroundColor: c.tile }]} />}
      {worked.map((w, i) => <View key={i} style={[at(w), { top: 3, bottom: 3, backgroundColor: c.blue }]} />)}
      {open && <View style={[at(open), { top: 1, bottom: 1, borderWidth: 1.5, borderStyle: "dashed", borderColor: c.red }]} />}
    </View>
  );
}

/** What the marks of a drawing mean. */
export function Legend({ items }: { items: { mark: ReactNode; label: string }[] }) {
  return (
    <Row gap={16} style={{ flexWrap: "wrap", rowGap: 4 }}>
      {items.map((x) => (
        <Row key={x.label} gap={7}>
          {x.mark}
          <Txt v="caption" tone="ink2">{x.label}</Txt>
        </Row>
      ))}
    </Row>
  );
}

export type DayMark = { state?: "approved" | "pending"; people?: number };

/** A month to choose days in: a first touch picks a day, a second one a later day to end on. */
export function Month({ today, from, to, marks, onPick }: { today: string; from: string | null; to: string | null; marks: (day: string) => DayMark; onPick: (from: string, to: string) => void }) {
  const { t, lang } = useLang();
  const c = usePalette();
  const [month, setMonth] = useState(() => `${(from ?? today).slice(0, 7)}-01`);
  const start = mondayOf(month);
  const next = addDays(`${month.slice(0, 7)}-28`, 5).slice(0, 7) + "-01";
  const weeks = Math.ceil((Date.parse(next) - Date.parse(start)) / (7 * 86_400_000));
  const step = (n: 1 | -1) => setMonth(n > 0 ? next : `${addDays(month, -1).slice(0, 7)}-01`);
  const first = month.slice(0, 7) <= today.slice(0, 7);
  const arrow = (n: 1 | -1, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(n > 0 ? "month_next" : "month_prev")} accessibilityState={{ disabled: off }} disabled={off} onPress={() => step(n)}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: off ? c.line : c.line2, backgroundColor: pressed ? c.tile : c.ground })}>
      <Icon name={n > 0 ? "next" : "prev"} size={18} color={off ? c.line2 : c.ink} />
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Txt v="lead" w="bold" style={{ flex: 1 }} accessibilityRole="header">{cap(fmt.month(month, lang))}</Txt>
        {arrow(-1, first)}
        {arrow(1, false)}
      </Row>
      <View>
        <View style={{ flexDirection: "row", paddingBottom: 4 }}>
          {Array.from({ length: 7 }, (_, i) => (
            <Txt key={i} v="caption" tone="ink2" center style={{ flex: 1 }}>{fmt.weekdayLetter(addDays(start, i), lang)}</Txt>
          ))}
        </View>
        <View style={{ borderTopWidth: 1, borderStartWidth: 1, borderColor: c.line }}>
          {Array.from({ length: weeks }, (_, w) => (
            <View key={w} style={{ flexDirection: "row" }}>
              {Array.from({ length: 7 }, (_, i) => {
                const day = addDays(start, w * 7 + i);
                const cell = { flex: 1, height: 46, borderEndWidth: 1, borderBottomWidth: 1, borderColor: c.line } as const;
                if (day.slice(0, 7) !== month.slice(0, 7)) return <View key={day} style={cell} />;
                const past = day <= today;
                const picked = !!from && !!to && day >= from && day <= to;
                const m = marks(day);
                const isToday = day === today;
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="button"
                    accessibilityLabel={[fmt.longDate(day, lang), isToday ? t("today") : null, m.state ? `${t("on_leave")} ${t(m.state === "approved" ? "st_approved" : "st_pending")}` : null, m.people ? `${t("team_off")} ${m.people}` : null].filter(Boolean).join(", ")}
                    accessibilityState={{ disabled: past, selected: picked }}
                    disabled={past}
                    onPress={() => (from && to === from && day > from ? onPick(from, day) : onPick(day, day))}
                    style={[cell, { backgroundColor: picked ? c.blue : i === 6 || past ? c.mist : c.ground }]}
                  >
                    {m.state && !picked && <View style={{ position: "absolute", top: 2, bottom: 2, start: 2, end: 2, borderWidth: 1.5, borderStyle: m.state === "pending" ? "dashed" : "solid", borderColor: c.blueText, backgroundColor: c.tile }} />}
                    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 2 }}>
                      <Num size={15} color={picked ? c.white : isToday ? c.blueText : past ? c.ink2 : c.ink} style={{ lineHeight: 19, fontFamily: FONT.hours }}>{String(Number(day.slice(8)))}</Num>
                      {/* The room for the circles is kept, so the numbers stay on one line. */}
                      <View style={{ height: 6, flexDirection: "row", gap: 3 }}>
                        {Array.from({ length: Math.min(3, m.people ?? 0) }, (_, k) => <View key={k} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: picked ? c.white : c.blueText }} />)}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
