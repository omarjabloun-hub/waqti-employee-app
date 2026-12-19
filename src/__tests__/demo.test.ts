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

it("follows the clock state machine", async () => {
  await expect(api.clock({ direction: "break_start" })).rejects.toMatchObject({ code: "not_clocked_in" });
  await api.clock({ direction: "in" });
  await api.clock({ direction: "break_start" });
  await expect(api.clock({ direction: "break_start" })).rejects.toBeInstanceOf(ApiError);
  await api.clock({ direction: "break_end" });
  const p = await api.clock({ direction: "out" });
  expect(p.source).toBe("mobile");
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
