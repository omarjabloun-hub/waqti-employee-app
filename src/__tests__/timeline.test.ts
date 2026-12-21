import type { DayPunch } from "../../vendor/api-client/index.ts";
import { absMin } from "../lib/time";
import type { Item } from "../offline/outbox";
import { buildEvents, summarize } from "../offline/timeline";

const TODAY = "2026-12-21";
// Company time is UTC+1: 07:00Z is 08:00 at the workshop.
const at = (hhmm: string) => `${TODAY}T${hhmm}:00+01:00`;
const now = (hhmm: string) => absMin(TODAY, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
let n = 0;
const queued = (direction: Item["direction"], time: string, extra: Partial<Item> = {}): Item => ({
  client_id: `q-${String(n++).padStart(6, "0")}`, scope: "s", direction, occurred_at: at(time), device_at: at(time), clock_offset_ms: 0, status: "pending", attempts: 0, ...extra,
});
const server = (id: string, direction: DayPunch["direction"], minute: number, client_id?: string): DayPunch & { client_id?: string } => ({
  id, minute, time: "", direction, source: "mobile", verify_mode: null, note: null, client_id,
});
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

  it("keeps the phone's time while the queue empties, unless the server says it recorded another", () => {
    const a = queued("in", "08:00", { status: "sent", server: { id: "p1", local_date: TODAY, local_min: 720, at: "" } });
    const b = queued("break_start", "10:00");
    // An older server stamps the receive time (12:00): the order of the day must not flip meanwhile.
    expect(summarize(buildEvents(day(), [a, b]).events, TODAY, now("12:01")).state).toBe("break");
    const skewed = { ...a, server: { ...a.server!, flags: ["clock_skew"] } };
    expect(buildEvents(day(), [skewed]).events[0].minute).toBe(720);
  });

  it("does not list the same server punch twice when two weeks overlap", () => {
    const p = server("p1", "in", 480);
    expect(buildEvents([...day(p), ...day(p)], []).events).toHaveLength(1);
  });
});
