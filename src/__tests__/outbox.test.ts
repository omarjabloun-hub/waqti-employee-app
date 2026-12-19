import { ApiError } from "../../vendor/api-client/index.ts";
import { enqueue, flush, loadOutbox, startOutbox, useOutbox } from "../offline/outbox";

jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });

const base = { direction: "in" as const, occurred_at: "2026-12-19T07:00:00Z" };
let items: unknown[] = [];
jest.mock("react", () => ({ ...jest.requireActual("react"), useSyncExternalStore: (_s: unknown, get: () => unknown) => get() }));
const snapshot = () => (items = useOutbox()) as { client_id: string; status: string; error?: string; attempts: number }[];

describe("punch outbox", () => {
  it("sends queued punches in order and drops them once accepted", async () => {
    const sent: string[] = [];
    startOutbox(async (q) => {
      sent.push(q.client_id);
    });
    await loadOutbox();
    await enqueue({ ...base, client_id: "a" });
    await enqueue({ ...base, client_id: "b", direction: "out" });
    await flush();
    expect(sent).toEqual(["a", "b"]);
    expect(snapshot()).toHaveLength(0);
  });

  it("keeps a punch when the network fails, marks it failed when the server refuses", async () => {
    let mode: "net" | "refuse" = "net";
    startOutbox(async () => {
      if (mode === "net") throw new TypeError("Network request failed");
      throw new ApiError(422, "outside_geofence", "far");
    });
    await enqueue({ ...base, client_id: "c" });
    await flush();
    expect(snapshot()[0]).toMatchObject({ client_id: "c", status: "pending", attempts: 1 });
    mode = "refuse";
    await flush();
    expect(snapshot()[0]).toMatchObject({ client_id: "c", status: "failed", error: "outside_geofence" });
  });
});
