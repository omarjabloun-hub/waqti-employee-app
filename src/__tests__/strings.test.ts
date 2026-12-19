import { fmt, strings } from "../i18n/strings";

it("every string exists in French and Arabic", () => {
  for (const [k, v] of Object.entries(strings)) {
    expect([k, v.fr.trim().length > 0]).toEqual([k, true]);
    expect([k, v.ar.trim().length > 0]).toEqual([k, true]);
  }
});

it("uses Tunisian month names in Arabic", () => {
  expect(fmt.longDate("2027-01-04", "ar")).toBe("الإثنين 4 جانفي");
  expect(fmt.longDate("2026-08-03", "fr", false)).toBe("3 août");
  expect(fmt.shortDate("2026-12-21", "fr")).toBe("21 déc.");
});

it("formats durations", () => {
  expect(fmt.duration(125, "fr")).toBe("2 h 05");
  expect(fmt.duration(-5, "fr")).toBe("0 h 00");
});
