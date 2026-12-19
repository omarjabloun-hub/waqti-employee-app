/* Company-local time. Tunisia is UTC+1 all year (no DST since 2009), and the
   API speaks in local dates and minutes, so we work in that frame. */

export const TUNIS_OFFSET_MIN = 60;

export function tunisNow(now = Date.now()) {
  const x = new Date(now + TUNIS_OFFSET_MIN * 60_000);
  return { date: x.toISOString().slice(0, 10), minute: x.getUTCHours() * 60 + x.getUTCMinutes() };
}

export function addDays(d: string, n: number): string {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

export function mondayOf(d: string): string {
  const x = new Date(`${d}T12:00:00Z`);
  return addDays(d, -((x.getUTCDay() + 6) % 7));
}

/** Minutes since epoch for a local date + minute (comparable across days). */
export const absMin = (date: string, minute: number) => Math.round(Date.parse(`${date}T00:00:00Z`) / 60_000) + minute;

export const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(((min % 60) + 60) % 60).padStart(2, "0")}`;

export function parseHHMM(s: string): number | null {
  const m = /^([01]?\d|2[0-3])[:h.]([0-5]\d)$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Local wall time of an ISO instant, in Tunis. */
export function localOf(iso: string) {
  return tunisNow(Date.parse(iso));
}
