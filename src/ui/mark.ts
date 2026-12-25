/*
  This file is the same in workforce-management (packages/ui/src/mark.ts) and in
  waqti-employee-app (src/ui/mark.ts): keep the two in step.

  Geometry of the Waqti mark: three people around a table that is a clock.
  The hands and the space around each person are real cut-outs, so the mark
  needs no background colour. Angles are in degrees, 0 at twelve o'clock.
*/
type Pt = readonly [number, number];
export type MarkCut = { cy: number; R: number; d: number; r: number; gap: number; w: number; m: number; h: number };

/** `normal` from 28 px up, `small` below: wider gaps and thicker hands. */
export const MARK: Record<"normal" | "small", MarkCut> = {
  normal: { cy: 56.5, R: 34.5, d: 36.5, r: 13.2, gap: 4.8, w: 11, m: 20.5, h: 15 },
  small: { cy: 56.5, R: 35, d: 36.5, r: 14, gap: 7, w: 14, m: 21, h: 16 },
};

const polar = (cx: number, cy: number, r: number, deg: number): Pt => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const n2 = (n: number) => +n.toFixed(2);
const at = (p: Pt) => `${n2(p[0])} ${n2(p[1])}`;

/** The table top: a disc with a notch in front of each of the three people. */
export function tableTop({ cy, R, d, r, gap }: MarkCut) {
  const q = r + gap;
  const k = (Math.acos((R * R + d * d - q * q) / (2 * R * d)) * 180) / Math.PI;
  let o = `M${at(polar(50, cy, R, k))}`;
  for (const a of [120, 240, 360]) o += `A${R} ${R} 0 0 1 ${at(polar(50, cy, R, a - k))}A${n2(q)} ${n2(q)} 0 0 0 ${at(polar(50, cy, R, a + k))}`;
  return `${o}Z`;
}

/** Two clock hands as one shape, joined in the middle. */
export function clockHands({ cy, w, m, h }: Pick<MarkCut, "cy" | "w" | "m" | "h">, minute: number, hour: number, cx = 50) {
  const c: Pt = [cx, cy];
  const H = w / 2;
  const add = (p: Pt, q: Pt, k: number): Pt => [p[0] + q[0] * k, p[1] + q[1] * k];
  const a = polar(0, 0, 1, minute);
  const b = polar(0, 0, 1, hour);
  const na: Pt = [-a[1], a[0]];
  const nb: Pt = [-b[1], b[0]];
  const ta = add(c, a, m);
  const tb = add(c, b, h);
  const cross = a[0] * b[1] - a[1] * b[0];
  const dot = a[0] * b[0] + a[1] * b[1];
  const L = H / Math.sin(Math.atan2(Math.abs(cross), dot) / 2 || 1e-6);
  const len = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
  const u: Pt = [(a[0] + b[0]) / len, (a[1] + b[1]) / len];
  const s = cross > 0 ? 1 : -1;
  return `M${[add(ta, na, H * s), add(ta, na, -H * s), add(c, u, -L), add(tb, nb, H * s), add(tb, nb, -H * s), add(c, u, L)].map(at).join("L")}Z`;
}

/** Where the three people sit: x, y, radius. The first one is the amber one. */
export const seatsOf = (v: MarkCut) => [0, 120, 240].map((a) => [...polar(50, v.cy, v.d, a).map(n2), v.r] as [number, number, number]);

/** Angles of the hands for a time of day in minutes. */
export const anglesAt = (min: number) => ({ minute: (min % 60) * 6, hour: (min % 720) / 2 });

/** The hands at a time of day (in minutes), to paint over the table in the colour of the page.
    Two hands from the middle, and behind it a point where their outer edges meet: never longer
    than the hands are wide, however close they come. */
export function handsAt(min: number, { cy, w, m, h }: Pick<MarkCut, "cy" | "w" | "m" | "h"> = MARK.normal, cx = 50): string {
  const { hour, minute } = anglesAt(min);
  const c: Pt = [cx, cy];
  const H = w / 2;
  const add = (p: Pt, q: Pt, k: number): Pt => [p[0] + q[0] * k, p[1] + q[1] * k];
  // All three pieces turn the same way, so they add up to one shape.
  const poly = (...p: Pt[]) => `M${p.map(at).join("L")}Z`;
  const hand = (u: Pt, l: number) => {
    const n: Pt = [-u[1], u[0]];
    return poly(add(c, n, H), add(add(c, n, H), u, l), add(add(c, n, -H), u, l), add(c, n, -H));
  };
  const a = polar(0, 0, 1, minute);
  const b = polar(0, 0, 1, hour);
  // The first of the two, clockwise.
  const [p, q] = a[0] * b[1] - a[1] * b[0] >= 0 ? [a, b] : [b, a];
  const dot = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1]));
  const len = Math.hypot(p[0] + q[0], p[1] + q[1]);
  const u: Pt = len > 0.05 ? [(p[0] + q[0]) / len, (p[1] + q[1]) / len] : [p[1], -p[0]];
  const back = Math.min(H * 1.15, H / Math.sin(Math.acos(dot) / 2 || 1e-6));
  const outer = (v: Pt, s: number): Pt => add(c, [-v[1], v[0]], H * s);
  return hand(a, m) + hand(b, h) + poly(c, outer(q, 1), add(c, u, -back), outer(p, -1));
}
