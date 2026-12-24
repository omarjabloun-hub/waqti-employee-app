/* A day drawn as a band of time (Mes heures). */
import type { DayView } from "../../vendor/api-client/index.ts";

export type Span = [number, number];
export type Now = { date: string; minute: number };

/** What the bands of a week share: the hours from the first arrival or start to the last departure or end. */
export function bandAxis(days: DayView[], now?: Now): Span {
  const at = days.flatMap((d) => [...(d.shift ? [d.shift.start_min, d.shift.end_min] : []), ...d.pairs.flat(), ...d.punches.map((p) => p.minute), ...(now?.date === d.date && d.punches.length ? [now.minute] : [])]);
  if (!at.length) return [8 * 60, 17 * 60];
  return [Math.floor(Math.min(...at) / 60) * 60, Math.ceil(Math.max(...at) / 60) * 60];
}

/** What a day's band is made of: the hours planned, the hours worked (breaks left out), the end nobody recorded. */
export function bandOf(d: DayView, now?: Now): { planned: Span | null; worked: Span[]; open: Span | null } {
  const worked: Span[] = d.pairs.map(([a, b]) => [a, b]);
  let open: Span | null = null;
  const last = [...d.punches].reverse().find((p) => p.direction === "in" || p.direction === "out");
  if (last?.direction === "in") {
    if (now?.date === d.date) worked.push([last.minute, Math.max(last.minute, now.minute)]);
    else open = [last.minute, Math.max(last.minute + 60, d.shift?.end_min ?? 0)];
  }
  let from: number | null = null;
  const pauses: Span[] = [];
  for (const p of d.punches) {
    if (p.direction === "break_start") from = p.minute;
    else if (p.direction === "break_end" && from !== null) {
      pauses.push([from, p.minute]);
      from = null;
    }
  }
  if (from !== null && now?.date === d.date) pauses.push([from, Math.max(from, now.minute)]);
  const cut = pauses.reduce<Span[]>((spans, [a, b]) => spans.flatMap(([x, y]): Span[] => (b <= x || a >= y ? [[x, y]] : [[x, Math.max(x, a)], [Math.min(y, b), y]])), worked);
  return { planned: d.shift ? [d.shift.start_min, d.shift.end_min] : null, worked: cut.filter(([a, b]) => b > a), open };
}
