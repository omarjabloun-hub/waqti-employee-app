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

it("counts the punches that wait on the phone", () => {
  expect(fmt.queued(1, "fr")).toBe("1 pointage sur le téléphone, pas encore envoyé");
  expect(fmt.queued(3, "fr")).toBe("3 pointages sur le téléphone, pas encore envoyés");
  expect([1, 2, 3, 11].map((n) => fmt.queued(n, "ar").split(" على")[0])).toEqual(["تسجيل واحد", "تسجيلان", "3 تسجيلات", "11 تسجيلًا"]);
  // No "(s)" anywhere: the sentence is written for the number.
  for (const v of Object.values(strings)) expect(v.fr).not.toMatch(/\(s\)/);
});
