import type { DayPunch } from "../../vendor/api-client/index.ts";
import { absMin } from "../lib/time";
import type { Item } from "../offline/outbox";
import { bestKnownMs, buildEvents, summarize, type TimeContext } from "../offline/timeline";

const TODAY = "2026-12-21";
// Company time is UTC+1: 07:00Z is 08:00 at the workshop.
const at = (hhmm: string) => `${TODAY}T${hhmm}:00+01:00`;
const now = (hhmm: string) => absMin(TODAY, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
let n = 0;
const queued = (direction: Item["direction"], time: string, extra: Partial<Item> = {}): Item => ({
  client_id: `q-${String(n++).padStart(6, "0")}`, scope: "s", direction, occurred_at: at(time), device_at: at(time), clock_offset_ms: 0, status: "pending", attempts: 0, ...extra,
});
const server = (id: string, direction: DayPunch["direction"], minute: number, client_id?: string, flags: string[] = []): DayPunch => ({
  id, minute, time: "", direction, source: "mobile", verify_mode: null, note: null, client_id: client_id ?? null, flags,
  received_at: "", received_after_min: 0, claimed_at: null, needs_review: false,
});
/** The phone's clocks agree with the server's and there is no uptime clock, unless a test says otherwise. */
const plain: TimeContext = { nowMs: Date.parse(at("18:00")), offsetMs: 0, uptime: null };
const day = (...punches: DayPunch[]) => [{ date: TODAY, punches }];
const state = (q: Item[], t: string, days = day()) => summarize(buildEvents(days, q).events, TODAY, now(t));

describe("clock state with punches that are still on the phone", () => {
  it("offline: in, break, back, out, each step from the one before", () => {
    const q: Item[] = [];
    expect(state(q, "07:55").state).toBe("out");
    q.push(queued("in", "08:00"));
    expect(state(q, "08:01")).toMatchObject({ state: "in", periodStart: { minute: 480 } });
    q.push(queued("break_start", "12:00"));
    expect(state(q, "12:10")).toMatchObject({ state: "break", breakAt: now("12:00"), worked: 240 });
    q.push(queued("break_end", "12:30"));
    expect(state(q, "13:00")).toMatchObject({ state: "in", worked: 270, breakAt: null });
    q.push(queued("out", "16:30"));
    const end = state(q, "17:00");
    expect(end).toMatchObject({ state: "out", worked: 480, hasIn: true });
    expect(end.shown.map((e) => [e.direction, e.sync])).toEqual([["in", "pending"], ["break_start", "pending"], ["break_end", "pending"], ["out", "pending"]]);
  });

  it("punches made within the same minute keep the order they were made in", () => {
    const q = [queued("in", "08:00"), queued("break_start", "08:00"), queued("break_end", "08:00")];
    expect(state(q, "08:00").state).toBe("in");
    expect(state(q.slice(0, 2), "08:00").state).toBe("break");
  });

  it("a punch waiting for a sign-in still counts; a refused one does not", () => {
    expect(state([queued("in", "08:00", { status: "needs_login" })], "09:00").state).toBe("in");
    const refused = queued("in", "08:00", { status: "refused", refusal: { status: 422, code: "outside_geofence", at: "" } });
    const s = state([refused], "09:00");
    expect(s.state).toBe("out");
    expect(s.shown).toHaveLength(0);
  });

  it("continues from what the server already has", () => {
    const s = state([queued("break_start", "12:00")], "12:05", day(server("p1", "in", 480)));
    expect(s).toMatchObject({ state: "break", worked: 240 });
  });
});

describe("each punch once", () => {
  it("a confirmed punch is shown from the queue until the server's list has it, then from the list", () => {
    const sent = queued("in", "08:00", { status: "sent", server: { id: "p1", local_date: TODAY, local_min: 480, at: "" } });
    const before = buildEvents(day(), [sent]);
    expect(before.events.map((e) => [e.key, e.sync])).toEqual([[sent.client_id, "sent"]]);
    expect(before.confirmed).toEqual([]);
    const after = buildEvents(day(server("p1", "in", 480)), [sent]);
    expect(after.events.map((e) => e.key)).toEqual(["p1"]);
    expect(after.confirmed).toEqual([sent.client_id]);
  });

  it("matches by client_id when the answer was lost and the punch is still marked pending", () => {
    const lost = queued("in", "08:00");
    const r = buildEvents(day(server("p9", "in", 480, lost.client_id)), [lost]);
    expect(r.events.map((e) => [e.key, e.sync])).toEqual([["p9", "sent"]]);
    expect(r.confirmed).toEqual([]); // the outbox still has to hear the server say it (replayed)
    expect(summarize(r.events, TODAY, now("09:00")).state).toBe("in");
  });

  it("a punch merged into an existing one (time clock, double tap) shows as that one", () => {
    const merged = queued("in", "08:03", { status: "sent", server: { id: "kiosk-1", local_date: TODAY, local_min: 478, merged: true, at: "" } });
    const listed = buildEvents(day(server("kiosk-1", "in", 478)), [merged]);
    expect(listed.events.map((e) => e.key)).toEqual(["kiosk-1"]);
    expect(listed.confirmed).toEqual([merged.client_id]);
    // Before the list is reloaded, the line already carries the time of the punch it was merged into.
    expect(buildEvents(day(), [merged]).events[0]).toMatchObject({ minute: 478, sync: "sent" });
  });

  it("does not list the same server punch twice when two weeks overlap", () => {
    const p = server("p1", "in", 480);
    expect(buildEvents([...day(p), ...day(p)], []).events).toHaveLength(1);
  });
});

describe("B1: a punch the server keeps for the manager to validate", () => {
  const held = (direction: Item["direction"], time: string, min: number, fix = "fix-1") =>
    queued(direction, time, { status: "held", server: { id: "v1", voided: true, fix_request_id: fix, flags: ["clock_skew"], local_date: TODAY, local_min: min, at: "" } });

  it("does not drive the clock state and is not worked time", () => {
    // The phone's clock was a day ahead when the employee "clocked in": the server did not believe it.
    const s = state([held("in", "08:00", 480)], "10:00");
    expect(s).toMatchObject({ state: "out", worked: 0, periodStart: null, hasIn: false });
    // It is in the list, marked for what it is, so the employee knows it exists.
    expect(s.shown.map((e) => [e.direction, e.sync])).toEqual([["in", "held"]]);
  });

  it("does not close or open a period among punches that count", () => {
    const s = state([held("out", "10:00", 600)], "12:00", day(server("p1", "in", 480)));
    expect(s).toMatchObject({ state: "in", worked: 240 });
    const t = state([queued("in", "08:00"), held("break_start", "09:00", 540), queued("out", "12:00")], "13:00");
    expect(t).toMatchObject({ state: "out", worked: 240 });
  });

  it("leaves the list once its correction request has been decided", () => {
    const h = held("in", "08:00", 480, "fix-9");
    const pending = buildEvents(day(), [h], { fixes: [{ id: "fix-9", status: "pending" }] });
    expect(pending.events.map((e) => e.sync)).toEqual(["held"]);
    expect(pending.confirmed).toEqual([]);
    for (const status of ["approved", "rejected", "cancelled"] as const) {
      const done = buildEvents(day(), [h], { fixes: [{ id: "fix-9", status }] });
      expect(done.events).toHaveLength(0);
      expect(done.confirmed).toEqual([h.client_id]);
    }
  });

  it("a punch voided on the server for another reason is simply not shown", () => {
    const voided = queued("in", "08:00", { status: "sent", server: { id: "v2", voided: true, at: "" } });
    expect(state([voided], "09:00")).toMatchObject({ state: "out", shown: [] });
  });
});

describe("S5: a blocked punch is still the employee's punch", () => {
  it("counts for the state of the day, and is marked as blocked", () => {
    const b = queued("in", "08:00", { status: "blocked", blocked: { reason: "http", status: 404, at: "" } });
    const s = state([b, queued("break_start", "12:00")], "12:30");
    expect(s).toMatchObject({ state: "break", worked: 240 });
    expect(s.shown.map((e) => e.sync)).toEqual(["blocked", "pending"]);
  });
});

describe("N1: what the server noted about a punch", () => {
  it("carries the flags of listed punches and of confirmed ones, known or not", () => {
    const sent = queued("out", "16:00", { status: "sent", server: { id: "p2", local_date: TODAY, local_min: 955, flags: ["clock_corrected", "offline", "something_new"], at: "" } });
    const r = buildEvents(day(server("p1", "in", 480, undefined, ["outside_geofence", "sequence_conflict"])), [sent]);
    expect(r.events.map((e) => e.flags)).toEqual([["outside_geofence", "sequence_conflict"], ["clock_corrected", "offline", "something_new"]]);
  });

  it("a confirmed punch shows the time the server recorded, not the phone's claim", () => {
    // The phone said 16:00; its clock was 5 minutes ahead and the server corrected it.
    const sent = queued("out", "16:00", { status: "sent", server: { id: "p2", local_date: TODAY, local_min: 955, flags: ["clock_corrected"], at: "" } });
    expect(buildEvents(day(), [sent]).events[0]).toMatchObject({ minute: 955, sync: "sent" });
    // Without local parts, the server's instant is used.
    const bare = queued("out", "16:00", { status: "sent", server: { id: "p3", occurred_at: `${TODAY}T14:55:00Z`, at: "" } });
    expect(buildEvents(day(), [bare]).events[0].minute).toBe(955);
  });
});

describe("N2: where a punch that is still on the phone sorts", () => {
  it("uses the uptime clock when it can: now, minus how long ago, in the server's time", () => {
    // The phone's wall clock is an hour behind the server. The punch was made 30 minutes ago by the uptime clock.
    const t: TimeContext = { nowMs: Date.parse(at("09:00")), offsetMs: 3_600_000, uptime: { ms: 5_000_000, boot: "b1" } };
    const q = queued("in", "08:30", { mono_ms: 5_000_000 - 30 * 60_000, boot_id: "b1" });
    expect(new Date(bestKnownMs(q, t)).toISOString()).toBe(new Date(Date.parse(at("09:30"))).toISOString());
    // After a reboot the uptime says nothing: the phone's time, corrected by the difference noted with the punch.
    expect(bestKnownMs({ ...q, clock_offset_ms: 3_600_000 }, { ...t, uptime: { ms: 9_000, boot: "b2" } })).toBe(Date.parse(at("09:30")));
    expect(bestKnownMs(q, { ...t, uptime: null })).toBe(Date.parse(at("08:30")));
  });

  it("a phone clock that is behind does not put a new punch before the server's corrected one", () => {
    // Server list: arrival at 08:00 (server time). The phone is an hour behind: at 12:00 server time it reads 11:00.
    // A break started now claims 11:00, which the correction places at 12:00, after the arrival and after an 11:30 punch.
    const t: TimeContext = { nowMs: Date.parse(at("11:00")), offsetMs: 3_600_000, uptime: null };
    const q = queued("break_start", "11:00", { clock_offset_ms: 3_600_000 });
    const r = buildEvents(day(server("p1", "in", 480), server("p2", "break_end", 690)), [q], { time: t });
    expect(r.events.map((e) => e.key)).toEqual(["p1", "p2", q.client_id]);
    expect(r.events[2].minute).toBe(720);
    expect(summarize(r.events, TODAY, now("12:05")).state).toBe("break");
  });

  it("the queue keeps the order it was made in, even across a clock change and a corrected confirmation", () => {
    // First punch confirmed and corrected by the server to 09:00. The second was made later but claims 08:10.
    const a = queued("in", "08:00", { status: "sent", server: { id: "p1", local_date: TODAY, local_min: 540, flags: ["clock_corrected"], at: "" } });
    const b = queued("break_start", "08:10");
    const c = queued("break_end", "08:05"); // the employee set the clock back in between
    const r = buildEvents(day(), [a, b, c], { time: plain });
    expect(r.events.map((e) => e.direction)).toEqual(["in", "break_start", "break_end"]);
    expect(r.events.map((e) => e.minute)).toEqual([540, 540, 540]);
    expect(summarize(r.events, TODAY, now("09:30")).state).toBe("in");
  });
});
