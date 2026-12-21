/* What the clock screen shows: the server's punches and the phone's queue as
   one list, each punch once, and the state (out / in / break) that follows
   from it. Pure functions, so the offline cases are tested without a screen. */
import type { DayPunch, Direction, FixRequest } from "../../vendor/api-client/index.ts";
import { TUNIS_OFFSET_MIN, absMin, localOf } from "../lib/time";
import type { Item } from "./outbox";
import { measuredOffset } from "./serverClock";
import { elapsedMs, uptimeNow, type Uptime } from "./uptime";

export type ClockState = "out" | "in" | "break";

export type Ev = {
  key: string;
  /** Minutes since epoch, company-local: the order of the day. */
  abs: number;
  date: string;
  minute: number;
  direction: Direction | null;
  source: DayPunch["source"];
  /** sent     recorded by the server and counted
      pending  on the phone only, on its way
      blocked  on the phone only, set aside after repeated unusable answers (still the employee's punch)
      held     recorded by the server but not counted until the manager validates it
      refused  the server said no */
  sync: "sent" | "pending" | "blocked" | "held" | "refused";
  /** What the server noted about the punch (see PunchFlag). Unknown values are kept as they are. */
  flags: string[];
  /** The queued punch behind this line, when it comes from the phone. */
  item?: Item;
};

/** Whether a line counts for the state of the day and the worked time. */
export const counts = (e: Ev) => e.sync === "sent" || e.sync === "pending" || e.sync === "blocked";

export const stateAfter = (d: Direction | null | undefined): ClockState => (d === "in" || d === "break_end" ? "in" : d === "break_start" ? "break" : "out");

/** How far back a punch still counts for the current state (a night shift fits in it). */
const RECENT_MIN = 20 * 60;

type ServerDay = { date: string; punches: (Pick<DayPunch, "id" | "minute" | "direction" | "source"> & { client_id?: string | null; flags?: string[] })[] };

/** What the phone knows about time right now. Given by tests; read from the phone otherwise. */
export type TimeContext = { nowMs: number; offsetMs: number; uptime: Uptime | null };

const timeNow = (): TimeContext => {
  const nowMs = Date.now();
  return { nowMs, offsetMs: measuredOffset(nowMs), uptime: uptimeNow() };
};

/** When a punch that is still on the phone happened, in the server's terms, as well as the phone can tell.
    The same reasoning as the server's: "now, minus how long ago by the uptime clock" when that is known
    (same boot), otherwise the phone's own time corrected by the difference measured when the punch was made. */
export function bestKnownMs(q: Pick<Item, "occurred_at" | "clock_offset_ms" | "mono_ms" | "boot_id">, t: TimeContext = timeNow()): number {
  const elapsed = elapsedMs(q, t.uptime);
  if (elapsed !== undefined) return t.nowMs + t.offsetMs - elapsed;
  return Date.parse(q.occurred_at) + (q.clock_offset_ms || 0);
}

export type BuildOptions = {
  /** The employee's correction requests, when the screen has them: a held punch whose request was decided is done. */
  fixes?: Pick<FixRequest, "id" | "status">[];
  time?: TimeContext;
};

/** Merges the server's days with the queue. A queued punch that the server's list already contains
    (same client_id, or the id the server gave it) is shown once, as the server's. `confirmed` lists
    those the outbox may now forget. */
export function buildEvents(days: ServerDay[], queue: Item[], opts: BuildOptions = {}): { events: Ev[]; confirmed: string[] } {
  const time = opts.time ?? timeNow();
  const rows: (Ev & { rank: number })[] = [];
  const ids = new Set<string>();
  const clientIds = new Set<string>();
  for (const d of days)
    for (const p of d.punches) {
      if (ids.has(p.id)) continue;
      ids.add(p.id);
      if (p.client_id) clientIds.add(p.client_id);
      rows.push({ key: p.id, abs: absMin(d.date, p.minute), date: d.date, minute: p.minute, direction: p.direction, source: p.source, sync: "sent", flags: p.flags ?? [], rank: 0 });
    }
  const decided = new Set((opts.fixes ?? []).filter((f) => f.status !== "pending").map((f) => f.id));
  const confirmed: string[] = [];
  // Punches still on the phone keep the order they were made in, whatever the clocks say.
  let floor = -Infinity;
  queue.forEach((q, n) => {
    const onServer = clientIds.has(q.client_id) || (q.server?.id !== undefined && ids.has(q.server.id));
    if (onServer && q.status !== "refused" && q.status !== "held") {
      // Sent and listed: done. Not yet marked sent (the answer was lost): the next retry will be answered "replayed".
      if (q.status === "sent") confirmed.push(q.client_id);
      return;
    }
    if (q.status === "held" && q.server?.fix_request_id && decided.has(q.server.fix_request_id)) {
      // The manager has decided: an accepted request is now a punch in the server's list, a rejected one is in "Heures".
      confirmed.push(q.client_id);
      return;
    }
    // Kept by the server without counting, and not for the manager to validate (voided since): nothing to show.
    if (q.status === "sent" && q.server?.voided) return;
    const acked = q.status === "sent" || q.status === "held";
    let at: { date: string; minute: number };
    if (acked && q.server?.local_date && q.server.local_min !== undefined) {
      // The server's own time for it (it may have corrected the phone's clock, or merged it into another punch).
      at = { date: q.server.local_date, minute: q.server.local_min };
      // What the phone made after it happened after it: later punches of the queue never sort before it.
      if (q.status === "sent") floor = Math.max(floor, (absMin(at.date, at.minute) - TUNIS_OFFSET_MIN) * 60_000);
    } else if (acked && q.server?.occurred_at && !Number.isNaN(Date.parse(q.server.occurred_at))) {
      at = localOf(q.server.occurred_at);
      if (q.status === "sent") floor = Math.max(floor, Date.parse(q.server.occurred_at));
    } else {
      let ms = bestKnownMs(q, time);
      if (q.status !== "refused") {
        ms = Math.max(ms, floor);
        floor = ms;
      }
      at = localOf(new Date(ms).toISOString());
    }
    rows.push({
      key: q.client_id,
      abs: absMin(at.date, at.minute),
      date: at.date,
      minute: at.minute,
      direction: q.direction,
      source: "mobile",
      sync: q.status === "sent" ? "sent" : q.status === "held" ? "held" : q.status === "refused" ? "refused" : q.status === "blocked" ? "blocked" : "pending",
      flags: q.server?.flags ?? [],
      item: q,
      rank: 1 + n,
    });
  });
  // Same minute: the server's punches first, then the queue in the order it was made.
  rows.sort((a, b) => a.abs - b.abs || a.rank - b.rank);
  return { events: rows.map(({ rank: _rank, ...e }) => e), confirmed };
}

export type Summary = {
  state: ClockState;
  /** The "in" that opened the current period, if any. */
  periodStart: Ev | null;
  /** Lines of the list: today's, plus the open period if it started yesterday. Refused punches are not in it;
      punches awaiting the manager are, marked as such, without counting. */
  shown: Ev[];
  /** Minutes worked in `shown` (breaks taken out), counting the open period up to now. */
  worked: number;
  /** Start of the break in progress, if any. */
  breakAt: number | null;
  hasIn: boolean;
};

/** The state follows every punch that counts or is on its way: pending ones count, so in → break → out works
    offline. A refused punch does not, and neither does one the server keeps for the manager to validate. */
export function summarize(events: Ev[], today: string, nowAbs: number): Summary {
  const valid = events.filter(counts);
  const recent = valid.filter((e) => e.abs > nowAbs - RECENT_MIN);
  const last = recent[recent.length - 1];
  const state = stateAfter(last?.direction);
  let periodStart: Ev | null = null;
  if (state !== "out") for (let i = recent.length - 1; i >= 0 && !periodStart; i--) if (recent[i].direction === "in") periodStart = recent[i];
  const from = periodStart;
  const inList = (e: Ev) => e.date === today || (from !== null && e.abs >= from.abs);
  const shown = events.filter((e) => e.sync !== "refused" && inList(e));

  let worked = 0;
  let openAt: number | null = null;
  let breakAt: number | null = null;
  for (const e of shown.filter(counts)) {
    if (e.direction === "in") {
      openAt = e.abs;
      breakAt = null;
    } else if (e.direction === "out") {
      if (openAt !== null) worked += e.abs - openAt - (breakAt !== null ? e.abs - breakAt : 0);
      openAt = null;
      breakAt = null;
    } else if (e.direction === "break_start") breakAt = e.abs;
    else if (e.direction === "break_end" && breakAt !== null) {
      worked -= e.abs - breakAt;
      breakAt = null;
    }
  }
  if (openAt !== null) worked += nowAbs - openAt - (breakAt !== null ? nowAbs - breakAt : 0);
  return { state, periodStart, shown, worked: Math.max(0, worked), breakAt: state === "break" ? breakAt : null, hasIn: shown.some((e) => counts(e) && e.direction === "in") };
}
