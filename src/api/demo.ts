/* Demo mode: an in-app fake of the Waqti API, behind the same typed client.
   Data is generated around today, kept on the phone, and never sent anywhere.
   It follows the real API's rules (clock state machine, leave statuses), so
   every screen has a single code path. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type * as T from "../../vendor/api-client/index.ts";
import { addDays, mondayOf, tunisNow } from "../lib/time";
import { net } from "../offline/net";

const KEY = "waqti.demo.v3";

type DPunch = { id: string; date: string; minute: number; direction: T.Direction; source: T.Punch["source"]; at: string };
type DShift = { id: string; day: string; start_min: number; end_min: number; break_min: number; role: string | null };
type State = {
  created: string;
  punches: DPunch[];
  shifts: DShift[];
  leaves: T.LeaveRequest[];
  fixes: T.FixRequest[];
  notifications: T.Notification[];
  adjust: Record<string, number>;
};

const EMP = "00000000-0000-4000-8000-0000000000a1";
const TENANT: T.Tenant = {
  id: "00000000-0000-4000-8000-0000000000t1",
  name: "Atelier Textile Monastir",
  slug: "demo",
  edition: "essentiel",
  timezone: "Africa/Tunis",
  locale: "fr",
  external_org_id: null,
  created_at: "2026-01-01T00:00:00Z",
  clock_mode: "both",
};
const LEAVE_TYPES: T.LeaveType[] = [
  { id: "lt-ca", code: "CA", name_fr: "Congé annuel", name_ar: "إجازة سنوية", paid: true, accrual_days_per_month: 1.5, requires_document: false, deducts_balance: true },
  { id: "lt-mal", code: "MAL", name_fr: "Maladie", name_ar: "مرض", paid: true, accrual_days_per_month: 0, requires_document: true, deducts_balance: false },
  { id: "lt-exc", code: "EXC", name_fr: "Congé exceptionnel (famille)", name_ar: "إجازة استثنائية (عائلية)", paid: true, accrual_days_per_month: 0, requires_document: false, deducts_balance: false },
  { id: "lt-ss", code: "SS", name_fr: "Sans solde", name_ar: "بدون أجر", paid: false, accrual_days_per_month: 0, requires_document: false, deducts_balance: false },
];
const COLLEAGUES = [
  ["Youssef", "Trabelsi"],
  ["Sonia", "Mejri"],
  ["Hichem", "Gharbi"],
];

let seq = 0;
const id = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Shift pattern by weekday (0 = Monday) for a given week offset. */
function patternFor(weekOffset: number, dow: number): [number, number, number] | null {
  if (dow === 6) return null; // Sunday: rest
  if (weekOffset === 1) return dow === 5 ? null : [22 * 60, 30 * 60, 30]; // night week, Saturday off
  if (dow === 5) return [6 * 60, 12 * 60, 0];
  return dow < 3 ? [6 * 60, 14 * 60, 30] : [14 * 60, 22 * 60, 30];
}

function seed(): State {
  const { date: today } = tunisNow();
  const mon = mondayOf(today);
  const shifts: DShift[] = [];
  for (let w = -1; w <= 1; w++) {
    for (let d = 0; d < 7; d++) {
      const p = patternFor(w, d);
      if (p) shifts.push({ id: id("sh"), day: addDays(mon, w * 7 + d), start_min: p[0], end_min: p[1], break_min: p[2], role: "Couture" });
    }
  }
  const punches: DPunch[] = [];
  const jitter = [3, -4, 7, 0, -2, 12, 1, -6, 4, 2, -1, 9];
  let j = 0;
  const past = shifts.filter((s) => s.day < today);
  const missing = past.length > 2 ? past[past.length - 2].day : null;
  for (const s of past) {
    const inAt = s.start_min + jitter[j++ % jitter.length];
    const outAt = s.end_min + Math.abs(jitter[j++ % jitter.length]);
    punches.push({ id: id("p"), date: s.day, minute: inAt, direction: "in", source: j % 3 ? "device" : "mobile", at: "" });
    if (s.day !== missing) punches.push({ id: id("p"), date: s.day, minute: outAt, direction: "out", source: "device", at: "" });
  }
  const created = new Date().toISOString();
  const leaves: T.LeaveRequest[] = [
    {
      id: id("lr"), employee_id: EMP, leave_type_id: "lt-ca", code: "CA", start_date: addDays(mon, 23), end_date: addDays(mon, 25),
      half_day: false, days: 3, reason: "Mariage d'une cousine", status: "approved", decided_at: created, decision_note: null, created_at: created,
    },
    {
      id: id("lr"), employee_id: EMP, leave_type_id: "lt-ca", code: "CA", start_date: addDays(mon, 37), end_date: addDays(mon, 37),
      half_day: true, days: 0.5, reason: null, status: "pending", decided_at: null, decision_note: null, created_at: created,
    },
  ];
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const notifications: T.Notification[] = [
    { id: 3, kind: "schedule_published", payload: { from: addDays(mon, 7), to: addDays(mon, 13) }, created_at: ago(2), read: false },
    { id: 2, kind: "leave_decided", payload: { status: "approved", start_date: leaves[0].start_date, end_date: leaves[0].end_date }, created_at: ago(26), read: false },
    { id: 1, kind: "open_shift.published", payload: { day: addDays(mon, 12), start: "06:00", end: "12:00" }, created_at: ago(50), read: true },
  ];
  return { created, punches, shifts, leaves, fixes: [], notifications, adjust: {} };
}

let cache: State | null = null;
async function load(): Promise<State> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY);
  cache = raw ? (JSON.parse(raw) as State) : seed();
  if (!raw) await save();
  return cache;
}
async function save() {
  if (cache) await AsyncStorage.setItem(KEY, JSON.stringify(cache));
}
export async function resetDemo() {
  cache = null;
  await AsyncStorage.removeItem(KEY);
}

// ---- time engine (simplified) ----

function dayView(s: State, date: string, today: string): T.DayView {
  const shift = s.shifts.find((x) => x.day === date) ?? null;
  const ps = s.punches.filter((p) => p.date === date).sort((a, b) => a.minute - b.minute);
  const pairs: [number, number][] = [];
  let open: number | null = null;
  let breaks = 0;
  let bStart: number | null = null;
  for (const p of ps) {
    if (p.direction === "in" && open === null) open = p.minute;
    else if (p.direction === "out" && open !== null) {
      pairs.push([open, p.minute]);
      open = null;
    } else if (p.direction === "break_start") bStart = p.minute;
    else if (p.direction === "break_end" && bStart !== null) {
      breaks += p.minute - bStart;
      bStart = null;
    }
  }
  const anomalies: T.Anomaly[] = [];
  if (open !== null && date < today) anomalies.push({ MissingOut: { in_at: open } });
  if (bStart !== null && date < today) anomalies.push({ MissingBreakEnd: { start_at: bStart } });
  let worked = pairs.reduce((a, [i, o]) => a + (o - i), 0) - breaks;
  if (breaks === 0 && shift && worked > 6 * 60) worked -= shift.break_min;
  const night = pairs.reduce((a, [i, o]) => a + Math.max(0, Math.min(o, 29 * 60) - Math.max(i, 21 * 60)), 0);
  const first = ps.find((p) => p.direction === "in");
  const late = shift && first && first.minute < shift.end_min ? Math.max(0, first.minute - shift.start_min - 5) : 0;
  const leave = s.leaves.find((l) => l.status === "approved" && l.start_date <= date && l.end_date >= date);
  const absent = !!shift && !leave && ps.length === 0 && date < today;
  return {
    date,
    shift: shift ? { employee_id: EMP, day: date, start_min: shift.start_min, end_min: shift.end_min, break_min: shift.break_min } : null,
    punches: ps.map((p) => ({ id: p.id, minute: p.minute, time: hhmm(p.minute), direction: p.direction, source: p.source, verify_mode: null, note: null })),
    pairs,
    worked: Math.max(0, worked),
    late,
    breaks,
    night,
    anomalies,
    needs_fix: anomalies.length > 0,
    holiday: null,
    leave: leave ? { code: leave.code, paid: true, half_day: leave.half_day } : null,
    absent,
  };
}
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function week(s: State, ws: string): T.WeekSheet {
  const today = tunisNow().date;
  const days = Array.from({ length: 7 }, (_, i) => dayView(s, addDays(ws, i), today));
  const worked = days.reduce((a, d) => a + d.worked, 0);
  const ot = Math.max(0, worked - 48 * 60);
  return {
    employee: { id: EMP, matricule: "M-0142", first_name: "Amira", last_name: "Ben Salah", team: "Couture", site_id: null },
    week_start: ws,
    rule_set: "Textile 48 h",
    days,
    totals: {
      worked,
      regular: worked - ot,
      overtime: ot ? [[75, ot]] : [],
      late: days.reduce((a, d) => a + d.late, 0),
      night: days.reduce((a, d) => a + d.night, 0),
      holiday_worked: 0,
      days_to_fix: days.filter((d) => d.needs_fix).length,
      over_cap: false,
      absent_days: days.filter((d) => d.absent).length,
      paid_leave_days: days.filter((d) => d.leave).length,
      unpaid_leave_days: 0,
      holidays: 0,
    },
    can_approve: false,
    status: ws < mondayOf(addDays(today, -7)) ? "approved" : "open",
    decided_at: null,
    approved_totals: null,
  };
}

function leaveDays(start: string, end: string, half: boolean) {
  if (half) return 0.5;
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) n++;
  return n;
}

function balances(s: State): T.Balance[] {
  return LEAVE_TYPES.filter((t) => t.deducts_balance).map((t) => {
    const mine = s.leaves.filter((l) => l.code === t.code);
    const taken = mine.filter((l) => l.status === "approved").reduce((a, l) => a + l.days, 0);
    const pending = mine.filter((l) => l.status === "pending").reduce((a, l) => a + l.days, 0);
    const accrued = 19.5;
    const adjusted = s.adjust[t.code] ?? 0;
    return { employee_id: EMP, leave_type_id: t.id, code: t.code, accrued, taken, adjusted, balance: accrued + adjusted - taken, pending };
  });
}

function lastDirection(s: State): T.Direction | null {
  const now = tunisNow();
  const nowAbs = Date.parse(`${now.date}T00:00:00Z`) / 60000 + now.minute;
  const recent = s.punches
    .map((p) => ({ p, abs: Date.parse(`${p.date}T00:00:00Z`) / 60000 + p.minute }))
    .filter((x) => x.abs > nowAbs - 20 * 60 && x.abs <= nowAbs + 1)
    .sort((a, b) => a.abs - b.abs);
  return recent.length ? recent[recent.length - 1].p.direction : null;
}

// ---- HTTP surface ----

class HttpError {
  constructor(readonly status: number, readonly code: string, readonly message: string) {}
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function route(method: string, path: string, q: URLSearchParams, body: Record<string, unknown>): Promise<unknown> {
  const s = await load();
  const today = tunisNow().date;
  const M = (m: string, p: RegExp) => (method === m ? p.exec(path) : null);
  let m: RegExpExecArray | null;

  if (M("GET", /^\/v1\/me$/))
    return { user_id: "demo-user", provider: "demo", email: "amira@demo.waqti.tn", tenant: TENANT, role: "employee", employee_id: EMP } satisfies T.Me;
  if (M("GET", /^\/v1\/tenant$/)) return TENANT;
  if (M("GET", /^\/v1\/me\/timesheet$/)) return week(s, q.get("week_start") ?? mondayOf(today));
  if (M("GET", /^\/v1\/me\/shifts$/)) {
    const from = q.get("from") ?? today;
    const to = q.get("to") ?? from;
    return s.shifts
      .filter((x) => x.day >= from && x.day <= to)
      .map((x): T.Shift => ({ ...x, employee_id: EMP, site_id: null, note: null, published_at: s.created }));
  }
  if (M("POST", /^\/v1\/me\/punches$/)) {
    const dir = body.direction as T.Direction;
    const st = lastDirection(s);
    const state = st === "in" || st === "break_end" ? "in" : st === "break_start" ? "on_break" : "out";
    if (dir === "break_start" && state !== "in") throw new HttpError(409, "not_clocked_in", "clock in before starting a break");
    if (dir === "break_end" && state !== "on_break") throw new HttpError(409, "not_on_break", "no break in progress");
    // The demo keeps the phone's time of an offline punch (proposed API change, see docs/DECISIONS.md).
    const at = typeof body.occurred_at === "string" ? body.occurred_at : new Date().toISOString();
    const local = tunisNow(Date.parse(at));
    let date = local.date;
    let minute = local.minute;
    // After midnight during a night shift, attach the punch to the shift's day.
    const prev = s.shifts.find((x) => x.day === addDays(local.date, -1) && x.end_min > 1440);
    if (prev && minute + 1440 <= prev.end_min + 240 && (dir !== "in" || state !== "out")) {
      date = prev.day;
      minute += 1440;
    }
    const p: DPunch = { id: id("p"), date, minute, direction: dir, source: "mobile", at };
    s.punches.push(p);
    await save();
    return {
      id: p.id, employee_id: EMP, badge_pin: null, device_id: null, occurred_at: at, local_date: date, local_min: minute,
      direction: dir, source: "mobile", verify_mode: null, voided_at: null, void_reason: null, note: null,
    } satisfies T.Punch;
  }
  if (M("GET", /^\/v1\/leave-types$/)) return LEAVE_TYPES;
  if (M("GET", /^\/v1\/leave-balances$/)) return balances(s);
  if (M("GET", /^\/v1\/leave-requests$/)) return [...s.leaves].sort((a, b) => b.start_date.localeCompare(a.start_date));
  if (M("POST", /^\/v1\/leave-requests$/)) {
    const t = LEAVE_TYPES.find((x) => x.code === body.leave_type || x.id === body.leave_type);
    if (!t) throw new HttpError(422, "unknown_leave_type", "unknown leave type");
    const start = String(body.start_date);
    const end = String(body.end_date);
    if (end < start) throw new HttpError(422, "invalid_dates", "end before start");
    const days = leaveDays(start, end, !!body.half_day);
    if (t.deducts_balance) {
      const b = balances(s).find((x) => x.code === t.code)!;
      if (b.balance - b.pending < days) throw new HttpError(422, "insufficient_balance", "not enough days");
    }
    const r: T.LeaveRequest = {
      id: id("lr"), employee_id: EMP, leave_type_id: t.id, code: t.code, start_date: start, end_date: end, half_day: !!body.half_day, days,
      reason: (body.reason as string) || null, status: "pending", decided_at: null, decision_note: null, created_at: new Date().toISOString(),
    };
    s.leaves.push(r);
    await save();
    return r;
  }
  if ((m = M("POST", /^\/v1\/leave-requests\/([^/]+)\/cancel$/))) {
    const r = s.leaves.find((x) => x.id === m![1]);
    if (!r) throw new HttpError(404, "not_found", "not found");
    r.status = "cancelled";
    await save();
    return r;
  }
  if (M("GET", /^\/v1\/me\/team-absences$/)) {
    const mon = mondayOf(today);
    return [
      { employee_id: "c1", first_name: COLLEAGUES[0][0], last_name: COLLEAGUES[0][1], start_date: addDays(mon, 2), end_date: addDays(mon, 4), half_day: false, pending: false },
      { employee_id: "c3", first_name: COLLEAGUES[2][0], last_name: COLLEAGUES[2][1], start_date: addDays(mon, 9), end_date: addDays(mon, 9), half_day: true, pending: true },
    ] satisfies T.TeamAbsence[];
  }
  if (M("GET", /^\/v1\/me\/fix-requests$/)) return [...s.fixes].reverse();
  if (M("POST", /^\/v1\/me\/fix-requests$/)) {
    const [h, mm] = String(body.time).split(":").map(Number);
    const f: T.FixRequest = {
      id: id("fx"), employee_id: EMP, day: String(body.date), minute: h * 60 + mm, direction: (body.direction as T.Direction) ?? null,
      reason: String(body.reason), status: "pending", punch_id: null, decided_at: null, decision_note: null, created_at: new Date().toISOString(),
    };
    s.fixes.push(f);
    await save();
    return f;
  }
  if (M("GET", /^\/v1\/notifications$/)) return q.get("unread") === "true" ? s.notifications.filter((n) => !n.read) : s.notifications;
  if (M("POST", /^\/v1\/notifications\/read-all$/)) {
    const n = s.notifications.filter((x) => !x.read).length;
    s.notifications.forEach((x) => (x.read = true));
    await save();
    return { marked: n };
  }
  if ((m = M("POST", /^\/v1\/notifications\/(\d+)\/read$/))) {
    s.notifications.forEach((x) => x.id === Number(m![1]) && (x.read = true));
    await save();
    return { ok: true };
  }
  throw new HttpError(404, "not_found", `demo: ${method} ${path}`);
}

/** A fetch() that answers from the demo state. Fails like a real network when the phone is offline. */
export const demoFetch: typeof fetch = async (input, init) => {
  await new Promise((r) => setTimeout(r, 180));
  if (!net.online) throw new TypeError("Network request failed");
  const u = new URL(String(input), "https://demo.waqti.local");
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  try {
    return json(await route((init?.method ?? "GET").toUpperCase(), u.pathname, u.searchParams, body));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
    throw e;
  }
};
