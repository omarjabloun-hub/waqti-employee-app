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
  const todays = async () => (await api.myWeek(mondayOf(tunisNow().date))).days.flatMap((d) => d.punches).filter((p) => p.source === "mobile");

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

  it("refuses a wrong sequence only on the live tap, never for a punch sent from the queue", async () => {
    const body = { direction: "break_end", client_id: "offline-0002", occurred_at: ago(90) };
    await expect(clock({ ...body, queued: false })).rejects.toMatchObject({ status: 409, code: "not_on_break" });
    const p = await clock({ ...body, queued: true });
    expect(p.flags).toEqual(expect.arrayContaining(["offline", "out_of_order"]));
  });

  it("records the receive time when the phone's clock is ahead, or the punch too old", async () => {
    const ahead = await clock({ direction: "in", client_id: "skewed-0001", occurred_at: ago(-30) });
    expect(ahead.flags).toContain("clock_skew");
    expect(Math.abs(Date.parse(ahead.occurred_at) - Date.now())).toBeLessThan(5_000);
    const old = await clock({ direction: "out", client_id: "ancient-0001", occurred_at: ago(60 * 72) });
    expect(old.flags).toContain("time_adjusted");
    expect(Math.abs(Date.parse(old.occurred_at) - Date.now())).toBeLessThan(5_000);
  });

  it("merges the same action made twice into one punch", async () => {
    const first = await clock({ direction: "in", client_id: "double-tap-1" });
    const second = await clock({ direction: "in", client_id: "double-tap-2" });
    expect(second).toMatchObject({ id: first.id, merged_into: first.id, client_id: "double-tap-1" });
    expect((await todays()).filter((p) => p.direction === "in")).toHaveLength(1);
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
  await expect(api.requestLeave({ leave_type: "CA", start_date: "2027-01-04", end_date: "2027-03-30" })).rejects.toMatchObject({ code: "insufficient_balance" });
  const r = await api.requestLeave({ leave_type: "CA", start_date: "2027-01-04", end_date: "2027-01-05" });
  expect(r).toMatchObject({ status: "pending", days: 2 });
  const c = await api.cancelLeave(r.id);
  expect(c.status).toBe("cancelled");
});
