import { createClient, ApiError } from "../../vendor/api-client/index.ts";
import { demoFetch, resetDemo } from "../api/demo";
import { mondayOf, tunisNow } from "../lib/time";

const api = createClient({ baseUrl: "https://demo.waqti.local", getToken: () => "demo", fetch: demoFetch });

beforeEach(() => resetDemo());

it("knows who I am", async () => {
  const me = await api.me();
  expect(me.employee_id).toBeTruthy();
  expect(me.tenant?.clock_mode).toBe("both");
});

it("follows the clock state machine for live punches", async () => {
  await expect(api.clock({ direction: "break_start" })).rejects.toMatchObject({ status: 409, code: "not_clocked_in" });
  await expect(api.clock({ direction: "out" })).rejects.toMatchObject({ code: "not_clocked_in" });
  await api.clock({ direction: "in" });
  await expect(api.clock({ direction: "break_end" })).rejects.toMatchObject({ code: "not_on_break" });
  await api.clock({ direction: "break_start" });
  await api.clock({ direction: "break_end" });
  const p = await api.clock({ direction: "out" });
  expect(p.source).toBe("mobile");
  await expect(api.clock({ direction: "sideways" as never })).rejects.toMatchObject({ status: 422 });
});

describe("offline-sync contract", () => {
  const clock = api.clock as (b: Record<string, unknown>) => ReturnType<typeof api.clock>;
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  // The punches this test made. The demo's own week also holds some made on a phone, on certain days of the week only.
  const todays = async () => (await api.myWeek(mondayOf(tunisNow().date))).days.flatMap((d) => d.punches).filter((p) => p.source === "mobile" && p.client_id);

  it("records a client_id once and answers a retry with the same punch", async () => {
    const first = await clock({ direction: "in", client_id: "retry-me-0001", occurred_at: ago(0) });
    const again = await clock({ direction: "in", client_id: "retry-me-0001", occurred_at: ago(0) });
    expect(first.replayed).toBeUndefined();
    expect(again).toMatchObject({ id: first.id, replayed: true, client_id: "retry-me-0001" });
    const mine = (await todays()).filter((p) => p.client_id === "retry-me-0001");
    expect(mine).toHaveLength(1);
  });

  it("refuses a client_id reused for another punch, and a malformed one", async () => {
    await clock({ direction: "in", client_id: "used-once-01" });
    await expect(clock({ direction: "out", client_id: "used-once-01" })).rejects.toMatchObject({ status: 409, code: "client_id_conflict" });
    await expect(clock({ direction: "out", client_id: "no" })).rejects.toMatchObject({ status: 422, code: "invalid_client_id" });
    await expect(clock({ direction: "out", client_id: "ok-id-0001", occurred_at: "yesterday" })).rejects.toMatchObject({ status: 422, code: "invalid_occurred_at" });
  });

  it("keeps the phone's time of an offline punch and flags it", async () => {
    const t = ago(180);
    const p = await clock({ direction: "in", client_id: "offline-0001", occurred_at: t });
    expect(p.occurred_at).toBe(t);
    expect(p.flags).toContain("offline");
    expect(p.local_min % 1440).toBe(tunisNow(Date.parse(t)).minute);
  });

  it("refuses a wrong sequence only when the employee is in front of the screen: not queued, and made within the last minute", async () => {
    // Live: just made, not from the queue.
    await expect(clock({ direction: "break_end", client_id: "live-000001", occurred_at: ago(0), queued: false })).rejects.toMatchObject({ status: 409, code: "not_on_break" });
    // From the queue: recorded, and whoever reads it is told.
    const q = await clock({ direction: "break_end", client_id: "queued-0001", occurred_at: ago(0.5), queued: true });
    expect(q.flags).toContain("sequence_conflict");
    expect(q.voided_at).toBeNull();
    // Not marked queued but made 90 minutes ago: nobody is in front of that answer any more. Recorded too.
    const late = await clock({ direction: "out", client_id: "late-000001", occurred_at: ago(90), queued: false });
    expect(late.flags).toEqual(expect.arrayContaining(["offline", "out_of_order"]));
  });

  it("B1: a time it cannot believe does not count: the punch is kept voided with a correction request for the manager", async () => {
    // The phone's clock is 30 minutes ahead and sent_at shows it: corrected, counted.
    const ahead = await clock({ direction: "in", client_id: "skewed-0001", occurred_at: ago(-30), sent_at: ago(-30) });
    // sent_at agrees with the server, so this claim really is 30 minutes in the future: not believed.
    const skew = await clock({ direction: "in", client_id: "skewed-0002", occurred_at: ago(-30), sent_at: ago(0) });
    expect(skew.flags).toContain("clock_skew");
    expect(skew.voided_at).not.toBeNull();
    expect(skew.fix_request_id).toBeTruthy();
    expect(ahead.flags).toContain("clock_corrected");
    expect(ahead.voided_at).toBeNull();
    const old = await clock({ direction: "out", client_id: "ancient-0001", occurred_at: ago(60 * 73), sent_at: ago(0) });
    expect(old.flags).toContain("time_adjusted");
    expect(old.voided_at).not.toBeNull();
    expect(old.fix_request_id).toBeTruthy();
    // Neither is in the timesheet; both are in the employee's correction requests, pending.
    expect((await todays()).map((p) => p.client_id)).toEqual(["skewed-0001"]);
    const fixes = await api.myFixRequests();
    expect(fixes.map((f) => f.id).sort()).toEqual([skew.fix_request_id, old.fix_request_id].sort());
    expect(fixes.every((f) => f.status === "pending")).toBe(true);
    // A retry gets the same held punch back, and no second request.
    const again = await clock({ direction: "in", client_id: "skewed-0002", occurred_at: ago(-30), sent_at: ago(0) });
    expect(again).toMatchObject({ id: skew.id, replayed: true, fix_request_id: skew.fix_request_id });
    expect(await api.myFixRequests()).toHaveLength(2);
    // 72 hours is still believed (Friday evening to Monday morning).
    const weekend = await clock({ direction: "in", client_id: "weekend-0001", occurred_at: ago(60 * 70), sent_at: ago(0), queued: true });
    expect(weekend.voided_at).toBeNull();
  });

  it("elapsed_ms wins over the phone's wall clock", async () => {
    // The phone's clock is 3 hours behind; its uptime says the punch was made 10 minutes ago.
    const claim = ago(190);
    const p = await clock({ direction: "in", client_id: "uptime-0001", occurred_at: claim, sent_at: ago(180), elapsed_ms: 10 * 60_000, queued: true });
    expect(p.flags).toEqual(expect.arrayContaining(["clock_corrected", "offline"]));
    expect(Math.abs(Date.parse(p.occurred_at) - (Date.now() - 10 * 60_000))).toBeLessThan(5_000);
    expect(p.claimed_at).toBe(claim);
    expect(p.voided_at).toBeNull();
    // Changing the phone's time before punching changes nothing: same elapsed, absurd claim.
    const cheat = await clock({ direction: "out", client_id: "uptime-0002", occurred_at: ago(60 * 8), sent_at: ago(60 * 8), elapsed_ms: 1_000, queued: true });
    expect(Math.abs(Date.parse(cheat.occurred_at) - Date.now())).toBeLessThan(5_000);
    expect(cheat.flags).toContain("clock_corrected");
  });

  it("a retry must repeat the same time: another time under the same client_id is a conflict", async () => {
    const t = ago(20);
    await clock({ direction: "in", client_id: "same-claim-1", occurred_at: t, queued: true });
    await expect(clock({ direction: "in", client_id: "same-claim-1", occurred_at: ago(5), queued: true })).rejects.toMatchObject({ status: 409, code: "client_id_conflict" });
    await expect(clock({ direction: "in", client_id: "same-claim-1", occurred_at: t, queued: true, sent_at: ago(0), elapsed_ms: 99 })).resolves.toMatchObject({ replayed: true });
  });

  it("merges the same action made twice into one punch", async () => {
    const first = await clock({ direction: "in", client_id: "double-tap-1" });
    const second = await clock({ direction: "in", client_id: "double-tap-2" });
    expect(second).toMatchObject({ id: first.id, merged_into: first.id, client_id: "double-tap-1" });
    expect((await todays()).filter((p) => p.direction === "in")).toHaveLength(1);
    // The retry of the second finds its own (voided) copy and is answered with the punch that counts.
    const retry = await clock({ direction: "in", client_id: "double-tap-2" });
    expect(retry).toMatchObject({ id: first.id, merged_into: first.id, replayed: true });
  });

  it("flags an imprecise or simulated position without refusing", async () => {
    const p = await clock({ direction: "in", client_id: "position-001", accuracy_m: 450, mocked: true });
    expect(p.flags).toEqual(expect.arrayContaining(["position_imprecise", "position_mocked"]));
  });
});

it("computes a week with one day to fix", async () => {
  const w = await api.myWeek(mondayOf(tunisNow().date));
  expect(w.days).toHaveLength(7);
});

it("refuses leave beyond the balance and accepts a valid request", async () => {
  await expect(api.requestLeave({ leave_type: "annual", start_date: "2027-01-04", end_date: "2027-03-30" })).rejects.toMatchObject({ code: "insufficient_balance" });
  const r = await api.requestLeave({ leave_type: "annual", start_date: "2027-01-04", end_date: "2027-01-05" });
  expect(r).toMatchObject({ status: "pending", days: 2 });
  const c = await api.cancelLeave(r.id);
  expect(c.status).toBe("cancelled");
});
