/* What the clock screen shows: the server's punches and the phone's queue as
   one list, each punch once, and the state (out / in / break) that follows
   from it. Pure functions, so the offline cases are tested without a screen. */
import type { DayPunch, Direction } from "../../vendor/api-client/index.ts";
import { absMin, localOf } from "../lib/time";
import type { Item } from "./outbox";

export type ClockState = "out" | "in" | "break";

export type Ev = {
  key: string;
  /** Minutes since epoch, company-local: the order of the day. */
  abs: number;
  date: string;
  minute: number;
  direction: Direction | null;
  source: DayPunch["source"];
  /** sent: confirmed by the server. pending: on the phone only. refused: the server said no. */
  sync: "sent" | "pending" | "refused";
  /** The queued punch behind this line, when it comes from the phone. */
  item?: Item;
};

export const stateAfter = (d: Direction | null | undefined): ClockState => (d === "in" || d === "break_end" ? "in" : d === "break_start" ? "break" : "out");

/** How far back a punch still counts for the current state (a night shift fits in it). */
const RECENT_MIN = 20 * 60;

type ServerDay = { date: string; punches: (DayPunch & { client_id?: string | null })[] };

/** Merges the server's days with the queue. A queued punch that the server's list already contains
    (same client_id, or the id the server gave it) is shown once, as the server's. `confirmed` lists
    those the outbox may now forget. */
export function buildEvents(days: ServerDay[], queue: Item[]): { events: Ev[]; confirmed: string[] } {
  const rows: (Ev & { rank: number })[] = [];
  const ids = new Set<string>();
  const clientIds = new Set<string>();
  for (const d of days)
    for (const p of d.punches) {
      if (ids.has(p.id)) continue;
      ids.add(p.id);
      if (p.client_id) clientIds.add(p.client_id);
      rows.push({ key: p.id, abs: absMin(d.date, p.minute), date: d.date, minute: p.minute, direction: p.direction, source: p.source, sync: "sent", rank: 0 });
    }
  const confirmed: string[] = [];
  queue.forEach((q, n) => {
    const onServer = clientIds.has(q.client_id) || (q.server?.id !== undefined && ids.has(q.server.id));
    if (onServer && q.status !== "refused") {
      // Sent and listed: done. Not yet marked sent (the answer was lost): the next retry will be answered "replayed".
      if (q.status === "sent") confirmed.push(q.client_id);
      return;
    }
    // Until the server's list shows it, a punch keeps the time it was made at, so the order of the day
    // holds while the queue empties. The server's time is used at once only if it says it recorded another one
    // (wrong phone clock, or the punch was merged into an existing one).
    const moved = q.server?.flags?.some((f) => f === "time_adjusted" || f === "clock_skew") || q.server?.merged;
    const adjusted = q.status === "sent" && moved && q.server?.local_date && q.server.local_min !== undefined;
    const at = adjusted ? { date: q.server!.local_date!, minute: q.server!.local_min! } : localOf(q.occurred_at);
    rows.push({
      key: q.client_id,
      abs: absMin(at.date, at.minute),
      date: at.date,
      minute: at.minute,
      direction: q.direction,
      source: "mobile",
      sync: q.status === "sent" ? "sent" : q.status === "refused" ? "refused" : "pending",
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
  /** Lines of the list: today's, plus the open period if it started yesterday. Refused punches are not in it. */
  shown: Ev[];
  /** Minutes worked in `shown` (breaks taken out), counting the open period up to now. */
  worked: number;
  /** Start of the break in progress, if any. */
  breakAt: number | null;
  hasIn: boolean;
};

/** The state follows every punch that is not refused: pending ones count, so in → break → out works offline. */
export function summarize(events: Ev[], today: string, nowAbs: number): Summary {
  const valid = events.filter((e) => e.sync !== "refused");
  const recent = valid.filter((e) => e.abs > nowAbs - RECENT_MIN);
  const last = recent[recent.length - 1];
  const state = stateAfter(last?.direction);
  let periodStart: Ev | null = null;
  if (state !== "out") for (let i = recent.length - 1; i >= 0 && !periodStart; i--) if (recent[i].direction === "in") periodStart = recent[i];
  const from = periodStart;
  const shown = valid.filter((e) => e.date === today || (from !== null && e.abs >= from.abs));

  let worked = 0;
  let openAt: number | null = null;
  let breakAt: number | null = null;
  for (const e of shown) {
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
  return { state, periodStart, shown, worked: Math.max(0, worked), breakAt: state === "break" ? breakAt : null, hasIn: shown.some((e) => e.direction === "in") };
}
