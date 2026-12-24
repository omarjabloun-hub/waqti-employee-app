/* Demo mode: an in-app fake of the Waqti API, behind the same typed client.
   Data is generated around today, kept on the phone, and never sent anywhere.
   It follows the real API's rules (clock state machine, leave statuses), so
   every screen has a single code path. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type * as T from "../../vendor/api-client/index.ts";
import { addDays, mondayOf, tunisNow } from "../lib/time";
import { linkUp } from "../offline/net";

const KEY = "waqti.demo.v5";

type DPunch = {
  id: string; date: string; minute: number; direction: T.Direction; source: T.Punch["source"]; at: string;
  client_id?: string; received_at?: string; flags?: T.PunchFlag[];
  /** Kept without counting: its time was not believed (fix_request_id), or it was the same action as another punch (duplicate_of). */
  voided?: boolean; claimed_at?: string; fix_request_id?: string; duplicate_of?: string; accuracy_m?: number; mocked?: boolean;
};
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
  name: "Groupe Sahel",
  slug: "demo",
  edition: "essentiel",
  timezone: "Africa/Tunis",
  locale: "fr",
  external_org_id: null,
  created_at: "2026-01-01T00:00:00Z",
  clock_mode: "both",
};
const LEAVE_TYPES: T.LeaveType[] = [
  // The codes and names of the real API (services/core-api/src/defaults.rs).
  { id: "lt-annual", code: "annual", name_fr: "Congé annuel", name_ar: "عطلة سنوية", paid: true, accrual_days_per_month: 1.5, requires_document: false, deducts_balance: true },
  { id: "lt-sick", code: "sick", name_fr: "Maladie", name_ar: "عطلة مرض", paid: true, accrual_days_per_month: 0, requires_document: true, deducts_balance: false },
  { id: "lt-family", code: "family", name_fr: "Événement familial", name_ar: "مناسبة عائلية", paid: true, accrual_days_per_month: 0, requires_document: true, deducts_balance: false },
  { id: "lt-unpaid", code: "unpaid", name_fr: "Sans solde", name_ar: "عطلة بدون أجر", paid: false, accrual_days_per_month: 0, requires_document: false, deducts_balance: false },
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

/** The instant of a company-local date + minute (Tunis is UTC+1 all year). */
const instant = (date: string, minute: number) => new Date(Date.parse(`${date}T00:00:00Z`) + (minute - 60) * 60_000).toISOString();

function seed(): State {
  const { date: today } = tunisNow();
  const mon = mondayOf(today);
  const shifts: DShift[] = [];
  for (let w = -1; w <= 1; w++) {
    for (let d = 0; d < 7; d++) {
      const p = patternFor(w, d);
      if (p) shifts.push({ id: id("sh"), day: addDays(mon, w * 7 + d), start_min: p[0], end_min: p[1], break_min: p[2], role: "Vente" });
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
    punches.push({ id: id("p"), date: s.day, minute: inAt, direction: "in", source: j % 3 ? "device" : "mobile", at: instant(s.day, inAt) });
    if (s.day !== missing) punches.push({ id: id("p"), date: s.day, minute: outAt, direction: "out", source: "device", at: instant(s.day, outAt) });
  }
  const created = new Date().toISOString();
  const leaves: T.LeaveRequest[] = [
    {
      id: id("lr"), employee_id: EMP, leave_type_id: "lt-annual", code: "annual", start_date: addDays(mon, 23), end_date: addDays(mon, 25),
      half_day: false, days: 3, reason: "Mariage d'une cousine", status: "approved", decided_at: created, decision_note: null, created_at: created,
    },
    {
      id: id("lr"), employee_id: EMP, leave_type_id: "lt-annual", code: "annual", start_date: addDays(mon, 37), end_date: addDays(mon, 37),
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
  const ps = s.punches.filter((p) => p.date === date && !p.voided).sort((a, b) => a.minute - b.minute);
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
    punches: ps.map((p) => {
      const after = p.at && p.received_at ? Math.max(0, Math.round((Date.parse(p.received_at) - Date.parse(p.at)) / 60_000)) : 0;
      return {
        id: p.id, minute: p.minute, time: hhmm(p.minute), direction: p.direction, source: p.source, verify_mode: null, note: null,
        client_id: p.client_id ?? null, flags: p.flags ?? [], received_at: p.received_at ?? p.at, received_after_min: after,
        claimed_at: p.claimed_at ?? null, needs_review: needsReview(p.flags ?? [], after),
      };
    }),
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
    employee: { id: EMP, matricule: "M-0142", first_name: "Amira", last_name: "Ben Salah", team: "Vente", site_id: null },
    week_start: ws,
    rule_set: "Régime 48 h",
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
    flagged_punches: days.reduce((a, d) => a + d.punches.filter((p) => p.needs_review).length, 0),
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

// Offline-sync contract: the same rules as the real API (services/core-api/src/modules/clocking.rs).
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const DIRECTIONS: T.Direction[] = ["in", "out", "break_start", "break_end"];
/** A phone clock may differ from the server's by this much and still be believed. */
const CLOCK_TOLERANCE_MS = 2 * 60_000;
/** A time older than this is not believed: the punch does not count until a manager accepts it. */
const MAX_PUNCH_AGE_MS = 72 * 3600_000;
/** A punch that happened longer ago than this was made offline. */
const OFFLINE_AFTER_MS = 2 * 60_000;
const LATE_AFTER_MIN = 30;
/** Same direction as the neighbouring punch within this: a double tap. Also how recent a punch must be for its author to be in front of the screen. */
const DOUBLE_TAP_MS = 60_000;
/** Same direction as a neighbouring punch made on a clock or by a manager within this: one action recorded twice. */
const SAME_ACTION_MS = 10 * 60_000;
const SEQUENCE_WINDOW_MS = 20 * 3600_000;
/** A retry must claim the same time as the first try, give or take this. */
const SAME_CLAIM_MS = 5_000;

const needsReview = (flags: string[], receivedAfterMin: number) =>
  flags.some((f) => (f === "offline" ? receivedAfterMin > LATE_AFTER_MIN : !["clock_corrected", "out_of_order", "position_imprecise", "duplicate"].includes(f)));

type EventTime = { at: number; claimed_at: number | null; flags: T.PunchFlag[]; trusted: boolean; propose: number };

/** When a punch counts, from the phone's claim and the server's clock (clocking.rs `event_time`). */
function eventTime(claim: number | null, sentAt: number | null, elapsedMs: number | null, now: number): EventTime {
  if (claim === null) return { at: now, claimed_at: null, flags: [], trusted: true, propose: now };
  const flags: T.PunchFlag[] = [];
  let corrected = claim;
  if (elapsedMs !== null && elapsedMs >= 0) {
    // The phone's uptime says how long ago it happened: the server's clock minus that is the time.
    const measured = now - elapsedMs;
    if (Math.abs(claim - measured) > CLOCK_TOLERANCE_MS) flags.push("clock_corrected");
    corrected = measured;
  } else if (sentAt !== null && Math.abs(now - sentAt) > CLOCK_TOLERANCE_MS) {
    corrected = claim + (now - sentAt);
    flags.push("clock_corrected");
  }
  if (corrected > now + CLOCK_TOLERANCE_MS) return { at: now, claimed_at: claim, flags: [...flags, "clock_skew"], trusted: false, propose: now };
  if (corrected < now - MAX_PUNCH_AGE_MS) return { at: now, claimed_at: claim, flags: [...flags, "time_adjusted"], trusted: false, propose: corrected };
  const at = Math.min(corrected, now);
  if (now - at > OFFLINE_AFTER_MS) flags.push("offline");
  return { at, claimed_at: at !== claim ? claim : null, flags, trusted: true, propose: at };
}

const stateOf = (d: T.Direction | null | undefined) => (d === "in" || d === "break_end" ? "in" : d === "break_start" ? "on_break" : "out");

/** Why `dir` does not follow from the punch before it (null: it does). */
function wrongAfter(dir: T.Direction, prev: DPunch | undefined): string | null {
  const state = stateOf(prev?.direction);
  if (dir === "in") return state !== "out" ? "already_clocked_in" : null;
  if (dir === "out") return state === "out" ? "not_clocked_in" : null;
  if (dir === "break_start") return state === "on_break" ? "already_on_break" : state === "out" ? "not_clocked_in" : null;
  return state !== "on_break" ? "not_on_break" : null;
}

const punchOut = (p: DPunch): T.Punch => ({
  id: p.id, employee_id: EMP, badge_pin: null, device_id: null, occurred_at: p.at, local_date: p.date, local_min: p.minute,
  direction: p.direction, source: p.source, verify_mode: null, voided_at: p.voided ? (p.received_at ?? p.at) : null,
  void_reason: p.voided ? (p.duplicate_of ? "Même pointage qu'un autre" : "Heure du téléphone non fiable : demande de correction envoyée au responsable") : null,
  note: null, client_id: p.client_id ?? null, received_at: p.received_at ?? p.at, claimed_at: p.claimed_at ?? null, flags: p.flags ?? [],
  accuracy_m: p.accuracy_m ?? null, mocked: p.mocked ?? null, duplicate_of: p.duplicate_of ?? null, fix_request_id: p.fix_request_id ?? null,
});

// ---- HTTP surface ----

class HttpError {
  constructor(readonly status: number, readonly code: string, readonly message: string) {}
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", date: new Date().toUTCString() } });

async function route(method: string, path: string, q: URLSearchParams, body: Record<string, unknown>): Promise<unknown> {
  const s = await load();
  const today = tunisNow().date;
  const M = (m: string, p: RegExp) => (method === m ? p.exec(path) : null);
  let m: RegExpExecArray | null;

  if (M("GET", /^\/healthz$/)) return { ok: true };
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
    if (!DIRECTIONS.includes(dir)) throw new HttpError(422, "invalid_direction", "unknown direction");
    const cid = body.client_id;
    if (cid !== undefined && cid !== null && (typeof cid !== "string" || !CLIENT_ID.test(cid))) throw new HttpError(422, "invalid_client_id", "client_id must be 8-64 chars of [A-Za-z0-9_-]");
    const time = (v: unknown, code: string): number | null => {
      if (v === undefined || v === null) return null;
      const t = typeof v === "string" ? Date.parse(v) : NaN;
      if (Number.isNaN(t)) throw new HttpError(422, code, "must be an RFC 3339 time");
      return t;
    };
    const claimed = time(body.occurred_at, "invalid_occurred_at");
    const sentAt = time(body.sent_at, "invalid_sent_at");
    const elapsed = typeof body.elapsed_ms === "number" && Number.isFinite(body.elapsed_ms) ? body.elapsed_ms : null;
    const queued = body.queued === true;

    // 1. Already recorded? A client_id is recorded once; a retry gets the stored punch back.
    if (typeof cid === "string") {
      const dup = s.punches.find((x) => x.client_id === cid);
      if (dup) {
        const first = Date.parse(dup.claimed_at ?? dup.at);
        if (dup.direction !== dir || (claimed !== null && Math.abs(claimed - first) > SAME_CLAIM_MS)) throw new HttpError(409, "client_id_conflict", "this client_id was already used for another punch");
        const kept = dup.duplicate_of ? s.punches.find((x) => x.id === dup.duplicate_of && !x.voided) : undefined;
        return kept ? { ...punchOut(kept), replayed: true, merged_into: kept.id } : { ...punchOut(dup), replayed: true };
      }
    }

    // 2. When it happened.
    const now = Date.now();
    const t = eventTime(claimed, sentAt, elapsed, now);
    const flags: T.PunchFlag[] = [...t.flags];
    const accuracy = typeof body.accuracy_m === "number" && Number.isFinite(body.accuracy_m) && body.accuracy_m >= 0 ? body.accuracy_m : undefined;
    if (accuracy !== undefined && accuracy > 100) flags.push("position_imprecise");
    if (body.mocked === true) flags.push("position_mocked");
    const local = tunisNow(t.at);
    const base = {
      direction: dir, source: "mobile" as const, at: new Date(t.at).toISOString(), client_id: typeof cid === "string" ? cid : undefined,
      received_at: new Date(now).toISOString(), claimed_at: t.claimed_at !== null ? new Date(t.claimed_at).toISOString() : undefined,
      accuracy_m: accuracy, mocked: typeof body.mocked === "boolean" ? body.mocked : undefined,
    };

    // 3. A time that cannot be believed: the punch does not count. It is kept and put to the manager as a correction request.
    if (!t.trusted) {
      const p = tunisNow(t.propose);
      const fix: T.FixRequest = {
        id: id("fx"), employee_id: EMP, day: p.date, minute: p.minute, direction: dir,
        reason: t.propose === now ? "Pointage fait sur le téléphone, dont l'horloge était fausse. L'heure proposée est celle de la réception." : "Pointage fait hors ligne sur le téléphone et reçu trop tard pour être compté.",
        status: "pending", punch_id: null, decided_at: null, decision_note: null, created_at: new Date(now).toISOString(),
      };
      s.fixes.push(fix);
      const held: DPunch = { ...base, id: id("p"), date: local.date, minute: local.minute, flags, voided: true, fix_request_id: fix.id };
      s.punches.push(held);
      await save();
      return punchOut(held);
    }

    // 4. Where it lands: the punch before and the punch after that moment.
    const line = s.punches.filter((x) => !x.voided && x.at).map((x) => ({ x, ms: Date.parse(x.at) })).sort((a, b) => a.ms - b.ms);
    const prev = [...line].reverse().find((n) => n.ms <= t.at && n.ms > t.at - SEQUENCE_WINDOW_MS);
    const next = line.find((n) => n.ms > t.at && n.ms < t.at + SEQUENCE_WINDOW_MS);
    // The same action twice (double tap, or the same arrival badged on a clock): one punch.
    for (const n of [prev, next]) {
      if (!n || n.x.direction !== dir) continue;
      const gap = Math.abs(t.at - n.ms);
      if (gap <= DOUBLE_TAP_MS || (n.x.source !== "mobile" && gap <= SAME_ACTION_MS)) {
        if (typeof cid === "string") {
          s.punches.push({ ...base, id: id("p"), date: local.date, minute: local.minute, flags: [...flags, "duplicate"], voided: true, duplicate_of: n.x.id });
          await save();
        }
        return { ...punchOut(n.x), merged_into: n.x.id };
      }
    }
    // Only someone in front of the screen (not from the queue, made just now) is refused for the order.
    // A punch from the queue is a fact of the past: recorded, and whoever reads it is told.
    const live = !queued && (claimed === null || now - t.at <= DOUBLE_TAP_MS);
    const wrong = wrongAfter(dir, prev?.x);
    if (wrong && live) throw new HttpError(409, wrong, wrong.replace(/_/g, " "));
    if (wrong) flags.push("sequence_conflict");
    if (next) flags.push("out_of_order");
    let date = local.date;
    let minute = local.minute;
    // After midnight during a night shift, attach the punch to the shift's day.
    const night = s.shifts.find((x) => x.day === addDays(local.date, -1) && x.end_min > 1440);
    if (night && minute + 1440 <= night.end_min + 240 && (dir !== "in" || stateOf(prev?.x.direction) !== "out")) {
      date = night.day;
      minute += 1440;
    }
    const p: DPunch = { ...base, id: id("p"), date, minute, flags };
    s.punches.push(p);
    await save();
    return punchOut(p);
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

/** A fetch() that answers from the demo state. The demo "server" can be reached exactly when the phone has a
    network (so airplane mode behaves as with a real server) and no outage is being simulated; then it fails
    like a real network. It does not read `net.online`: that is the RESULT of requests like this one. */
export const demoFetch: typeof fetch = async (input, init) => {
  await new Promise((r) => setTimeout(r, 180));
  if (!linkUp()) throw new TypeError("Network request failed");
  const u = new URL(String(input), "https://demo.waqti.local");
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  try {
    return json(await route((init?.method ?? "GET").toUpperCase(), u.pathname, u.searchParams, body));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
    throw e;
  }
};
