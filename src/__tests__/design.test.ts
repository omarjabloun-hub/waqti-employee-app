/* The parts of the design that are computed: the line that follows the scroll,
   the band of a day, the hands of the clock, the titles that say the news. */
import type { DayView } from "../../vendor/api-client/index.ts";
import { news } from "../i18n/news";
import { arForm, fmt } from "../i18n/strings";
import { bandAxis, bandOf } from "../lib/band";
import { stops } from "../lib/scroll";
import { handsAt } from "../ui/mark";

describe("the line of the bottom bar", () => {
  const growing = (a: number[]) => a.every((v, i) => i === 0 || v > a[i - 1]);

  it("always gets increasing positions, also before anything has been measured", () => {
    for (const calm of [false, true]) {
      expect(growing(stops([0, 0, 0, 0], 0, calm).input)).toBe(true);
      expect(growing(stops([0, 900, 1500, 2400], 696, calm).input)).toBe(true);
      expect(growing(stops([0, 200, 260, 300], 696, calm).input)).toBe(true);
    }
  });

  it("rests on a part once its head is well inside the screen", () => {
    const { input, output } = stops([0, 1000, 2000, 3000], 700);
    expect(input).toHaveLength(output.length);
    // A tap on a part puts its head at the top: the line has arrived before that.
    expect(input[2 * 2]).toBeLessThan(2000);
    expect(output).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });
});

describe("the band of a day", () => {
  const day = (over: Partial<DayView>): DayView => ({ date: "2026-12-22", shift: null, punches: [], pairs: [], worked: 0, ...over }) as DayView;
  const punch = (direction: string, minute: number) => ({ direction, minute }) as DayView["punches"][number];
  const shift = { start_min: 360, end_min: 840, break_min: 30 } as DayView["shift"];

  it("cuts the breaks out of the hours worked", () => {
    const d = day({ shift, pairs: [[360, 840]], punches: [punch("in", 360), punch("break_start", 600), punch("break_end", 630), punch("out", 840)] });
    expect(bandOf(d)).toEqual({ planned: [360, 840], worked: [[360, 600], [630, 840]], open: null });
  });

  it("runs until now for today, and shows a missing end on another day", () => {
    const d = day({ shift, punches: [punch("in", 367)] });
    expect(bandOf(d, { date: "2026-12-22", minute: 500 })).toMatchObject({ worked: [[367, 500]], open: null });
    expect(bandOf(d, { date: "2026-12-23", minute: 500 })).toMatchObject({ worked: [], open: [367, 840] });
  });

  it("shares one axis for the week, on whole hours", () => {
    expect(bandAxis([day({ shift }), day({ pairs: [[352, 852]] })])).toEqual([300, 900]);
    expect(bandAxis([])).toEqual([480, 1020]);
  });
});

it("draws the hands at every minute of the day without a long point", () => {
  for (let m = 0; m < 1440; m++) {
    const xy = [...handsAt(m).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((a) => [Number(a[1]), Number(a[2])]);
    expect(xy.flat().every(Number.isFinite)).toBe(true);
    // Nothing further from the middle than the end of the long hand (20.5) and half its width (5.5).
    expect(Math.max(...xy.map(([x, y]) => Math.hypot(x - 50, y - 56.5)))).toBeLessThan(21.3);
  }
});

describe("titles that say the news", () => {
  it("uses the Arabic word for one, two, a few and many", () => {
    expect([1, 2, 3, 10, 11, 99, 100, 103].map(arForm)).toEqual(["one", "two", "few", "few", "many", "many", "many", "few"]);
    expect([1, 2, 3, 12, 0.5].map((n) => fmt.days(n, "ar"))).toEqual(["يوم واحد", "يومان", "3 أيام", "12 يومًا", "0.5 يوم"]);
    expect([0.5, 1, 1.5, 2].map((n) => fmt.days(n, "fr"))).toEqual(["0,5 jour", "1 jour", "1,5 jour", "2 jours"]);
  });

  it("speaks of the days to fix and of the leave left", () => {
    expect(news.daysToFix(1, "fr")).toBe("Une journée est à corriger.");
    expect(news.daysToFix(2, "ar")).toBe("يومان يحتاجان تصحيحًا.");
    expect(news.daysLeft(16.5, "fr")).toBe("Il vous reste 16,5\u00a0jours de congé.");
    expect(news.daysLeft(0, "fr")).toBe("Il ne vous reste plus de congé.");
  });
});
