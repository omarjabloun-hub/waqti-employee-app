import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError, createClient } from "../../vendor/api-client/index.ts";
import { demoFetch, resetDemo } from "../api/demo";
import { mondayOf, tunisNow } from "../lib/time";
import {
  BACKOFF_CAP_MS, CLIENT_ID_RE, FIX_WAIT_MS, LEGACY_SCOPE, LIVE_WINDOW_MS, OUTBOX_CORRUPT_PREFIX, OUTBOX_KEY, OUTBOX_KEY_V1, SEND_DEADLINE_MS,
  __resetOutboxForTests, activate, backoffMs, classify, confirmSeen, deactivate, dismiss, enqueue, flush, loadOutbox, newClientId, outboxView, release,
  unsentFor, waitSettled, whenIdle, type Item, type Sender,
} from "../offline/outbox";

jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });

const A = "https://a.example|emp-a";
const B = "https://a.example|emp-b";
let n = 0;
const punch = (scope: string, direction: Item["direction"] = "in", id = `client-${String(n++).padStart(4, "0")}`) => ({
  scope,
  direction,
  client_id: id,
  occurred_at: new Date(Date.parse("2026-12-19T07:00:00Z") + n * 60_000).toISOString(),
});

const stored = async () => (JSON.parse((await AsyncStorage.getItem(OUTBOX_KEY)) ?? '{"items":[]}') as { items: Item[] }).items;
const ids = (items: Item[]) => items.map((i) => i.client_id);
const tick = () => jest.advanceTimersByTimeAsync(0);
/** A sender whose answers the test gives by hand. */
function manualSender() {
  const calls: { q: Item; resolve: (v?: unknown) => void; reject: (e: unknown) => void }[] = [];
  const send: Sender = (q) => new Promise((resolve, reject) => calls.push({ q, resolve, reject }));
  return { send, calls };
}
/** Lets the pass started by enqueue/activate finish, without triggering another one. */
const idle = async () => {
  await tick();
  await whenIdle();
  await tick();
};
const netError = () => new TypeError("Network request failed");

beforeEach(async () => {
  __resetOutboxForTests();
  await AsyncStorage.clear();
  jest.clearAllTimers();
});

afterEach(async () => {
  // Let anything still in flight end (a hung send hits its deadline) so tests do not leak into each other.
  deactivate();
  await jest.advanceTimersByTimeAsync(SEND_DEADLINE_MS + 1_000);
  await whenIdle();
});

describe("saved before anything is sent", () => {
  it("a punch is on the phone's storage before the sender is called", async () => {
    let seenInStorage: string[] = [];
    activate(A, async (q) => {
      seenInStorage = ids(await stored());
      expect(q.client_id).toBe("first-punch");
    });
    const { durable } = await enqueue(punch(A, "in", "first-punch"));
    expect(durable).toBe(true);
    await idle();
    expect(seenInStorage).toEqual(["first-punch"]);
  });

  it("survives the app being killed right after the tap, and is sent at the next start", async () => {
    await enqueue(punch(A, "in", "killed-01"));
    __resetOutboxForTests(); // memory gone, storage stays: a killed app
    expect(outboxView().items).toHaveLength(0);
    const sent: string[] = [];
    activate(A, async (q) => void sent.push(q.client_id));
    await loadOutbox();
    await idle();
    expect(sent).toEqual(["killed-01"]);
    expect((await stored())[0]).toMatchObject({ client_id: "killed-01", status: "sent" });
  });

  it("survives a kill in the middle of a send: sent again with the same client_id", async () => {
    const first = manualSender();
    activate(A, first.send);
    await enqueue(punch(A, "in", "midflight"));
    await tick();
    expect(first.calls).toHaveLength(1); // request is out, no answer yet
    __resetOutboxForTests();
    const second: string[] = [];
    activate(A, async (q) => void second.push(q.client_id));
    await loadOutbox();
    await idle();
    expect(second).toEqual(["midflight"]);
  });

  it("says so when the phone's storage refuses the write, and still tries to send", async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk full"));
    const sent: string[] = [];
    activate(A, async (q) => void sent.push(q.client_id));
    await loadOutbox();
    const { durable } = await enqueue(punch(A, "in", "no-disk-1"));
    expect(durable).toBe(false);
    await idle();
    expect(sent).toEqual(["no-disk-1"]);
    expect(outboxView().storageProblem).toBeNull(); // the next write went through
  });

  it("makes ids the server accepts, all different", () => {
    const made = new Set(Array.from({ length: 500 }, () => newClientId()));
    expect(made.size).toBe(500);
    for (const id of made) expect(id).toMatch(CLIENT_ID_RE);
  });

  it("refuses a punch without an account or with a bad id", async () => {
    await expect(enqueue(punch("", "in"))).rejects.toThrow();
    await expect(enqueue(punch(LEGACY_SCOPE, "in"))).rejects.toThrow();
    await expect(enqueue(punch(A, "in", "short"))).rejects.toThrow();
  });
});

describe("sent once", () => {
  const api = (f: typeof fetch) => createClient({ baseUrl: "https://demo.waqti.local", getToken: () => "demo", fetch: f });
  const viaDemo = (f: typeof fetch): Sender => (q) =>
    (api(f).clock as (b: Record<string, unknown>) => Promise<unknown>)({ direction: q.direction, client_id: q.client_id, occurred_at: q.occurred_at });
  /** Runs timers (the demo answers after 180 ms) until the promise settles. */
  async function run<T>(p: Promise<T>): Promise<T> {
    let done = false;
    void p.then(() => (done = true), () => (done = true));
    for (let i = 0; i < 50 && !done; i++) await jest.advanceTimersByTimeAsync(100);
    return p;
  }
  const mine = async (cid: string) => {
    const w = await run(api(demoFetch).myWeek(mondayOf(tunisNow().date)));
    return w.days.flatMap((d) => d.punches).filter((p) => p.client_id === cid);
  };

  beforeEach(() => resetDemo());

  it("the answer is lost, the retry carries the same client_id, the server keeps one punch", async () => {
    let drop = true;
    const lossy: typeof fetch = async (input, init) => {
      const r = await demoFetch(input, init); // the server records the punch...
      if (drop && init?.method === "POST") {
        drop = false;
        throw netError(); // ...but the phone never gets the answer
      }
      return r;
    };
    activate(A, viaDemo(lossy));
    await idle();
    const cid = newClientId();
    await run(enqueue({ scope: A, direction: "in", client_id: cid, occurred_at: new Date().toISOString() }));
    await run(whenIdle());
    expect(outboxView().items[0]).toMatchObject({ status: "pending", attempts: 1, last_error: { kind: "network" } });
    expect(await mine(cid)).toHaveLength(1);
    await run(flush());
    expect(outboxView().items[0]).toMatchObject({ status: "sent", server: { replayed: true } });
    expect(await mine(cid)).toHaveLength(1);
  });

  it("a send that never answers is given up after the deadline and retried", async () => {
    const hung = manualSender();
    activate(A, hung.send);
    await idle();
    await enqueue(punch(A, "in", "hung-0001"));
    await tick();
    expect(outboxView().syncing).toBe(true);
    await jest.advanceTimersByTimeAsync(SEND_DEADLINE_MS + 10);
    await idle();
    expect(outboxView()).toMatchObject({ syncing: false, unsent: 1, lastError: { kind: "timeout" } });
    expect(outboxView().nextRetryAt).not.toBeNull();
    await jest.advanceTimersByTimeAsync(2_100); // first backoff is 1-2 s
    expect(hung.calls).toHaveLength(2);
    expect(hung.calls[1].q.client_id).toBe("hung-0001");
    hung.calls[1].resolve({ id: "srv-1" });
    await tick();
    expect(outboxView().items[0]).toMatchObject({ status: "sent", server: { id: "srv-1" } });
  });

  it("does not send the same punch twice when flush is called many times", async () => {
    const s = manualSender();
    activate(A, s.send);
    await enqueue(punch(A));
    void flush();
    void flush();
    void flush();
    await tick();
    expect(s.calls).toHaveLength(1);
    s.calls[0].resolve();
    await tick();
    await idle();
    expect(s.calls).toHaveLength(1);
  });

  it("keeps the same body for a client_id: a position arriving after the first attempt is not added", async () => {
    const s = manualSender();
    activate(A, s.send);
    const { item } = await enqueue(punch(A), { awaitingFix: true });
    await release(item.client_id);
    await tick();
    s.calls[0].reject(netError());
    await tick();
    await release(item.client_id, { latitude: 35.7, longitude: 10.8 });
    await tick();
    expect(outboxView().items[0].latitude).toBeUndefined();
  });
});

describe("sign-in problems", () => {
  it("401 keeps the punch, waits for a sign-in, then sends it", async () => {
    let signedIn = false;
    const sent: string[] = [];
    const send: Sender = async (q) => {
      if (!signedIn) throw new ApiError(401, "unauthorized", "token expired");
      sent.push(q.client_id);
    };
    activate(A, send);
    await enqueue(punch(A, "in", "auth-0001"));
    await enqueue(punch(A, "out", "auth-0002"));
    await idle();
    expect(outboxView()).toMatchObject({ needsLogin: true, unsent: 2 });
    expect((await stored()).map((i) => i.status)).toEqual(["needs_login", "pending"]);
    // Automatic triggers do not hammer the server with a dead token.
    await flush();
    await jest.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(sent).toEqual([]);
    // Signing in again with the same account opens the outbox again.
    signedIn = true;
    activate(A, send);
    await tick();
    await idle();
    expect(sent).toEqual(["auth-0001", "auth-0002"]);
    expect(outboxView()).toMatchObject({ needsLogin: false, unsent: 0 });
  });

  it("'sync now' tries again a punch that was waiting for a sign-in", async () => {
    let ok = false;
    activate(A, async () => {
      if (!ok) throw new ApiError(401, "unauthorized", "");
    });
    await enqueue(punch(A));
    await idle();
    expect(outboxView().needsLogin).toBe(true);
    ok = true;
    await flush({ manual: true });
    expect(outboxView()).toMatchObject({ needsLogin: false, unsent: 0 });
  });
});

describe("each punch with its account", () => {
  it("never sends account A's punches with account B's sender", async () => {
    const sentA: string[] = [];
    const sentB: string[] = [];
    await enqueue(punch(A, "in", "of-a-0001"));
    await enqueue(punch(A, "out", "of-a-0002"));
    const closeB = activate(B, async (q) => void sentB.push(q.client_id));
    await enqueue(punch(B, "in", "of-b-0001"));
    await idle();
    await jest.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(sentB).toEqual(["of-b-0001"]);
    expect(outboxView()).toMatchObject({ scope: B, others: 2 });
    expect(ids(outboxView().items)).toEqual(["of-b-0001"]); // B does not even see A's punches
    expect(await unsentFor(A)).toBe(2);
    closeB();
    // A signs in again on this phone: its punches go, with its own sender.
    activate(A, async (q) => void sentA.push(q.client_id));
    await tick();
    await idle();
    expect(sentA).toEqual(["of-a-0001", "of-a-0002"]);
    expect(sentB).toEqual(["of-b-0001"]);
  });

  it("stops at once when the account changes in the middle of a pass", async () => {
    const a = manualSender();
    const sentB: string[] = [];
    activate(A, a.send);
    await enqueue(punch(A, "in", "mid-a-0001"));
    await enqueue(punch(A, "out", "mid-a-0002"));
    await tick();
    expect(a.calls).toHaveLength(1);
    activate(B, async (q) => void sentB.push(q.client_id)); // A signs out, B signs in
    a.calls[0].resolve({ id: "srv-a1" }); // A's request, sent with A's token, was accepted
    await tick();
    await idle();
    expect(a.calls).toHaveLength(1); // A's second punch was not sent by anyone
    expect(sentB).toEqual([]);
    const s = await stored();
    expect(s.find((i) => i.client_id === "mid-a-0001")).toMatchObject({ status: "sent", scope: A });
    expect(s.find((i) => i.client_id === "mid-a-0002")).toMatchObject({ status: "pending", scope: A });
  });

  it("does nothing when nobody is signed in", async () => {
    await enqueue(punch(A));
    await flush();
    expect(await unsentFor(A)).toBe(1);
  });
});

describe("order and retries", () => {
  it("sends oldest first", async () => {
    const sent: string[] = [];
    activate(A, async (q) => void sent.push(q.client_id));
    await loadOutbox();
    const made = [punch(A, "in"), punch(A, "break_start"), punch(A, "break_end"), punch(A, "out")];
    for (const p of made) await enqueue(p);
    await idle();
    expect(sent).toEqual(made.map((p) => p.client_id));
  });

  it("a network failure stops the pass: nothing overtakes the punch that failed", async () => {
    let up = false;
    const tried: string[] = [];
    activate(A, async (q) => {
      tried.push(q.client_id);
      if (!up) throw netError();
    });
    await enqueue(punch(A, "in", "order-001"));
    await enqueue(punch(A, "out", "order-002"));
    await idle();
    expect(new Set(tried)).toEqual(new Set(["order-001"]));
    up = true;
    await flush();
    expect(tried.slice(-2)).toEqual(["order-001", "order-002"]);
    expect(outboxView().unsent).toBe(0);
  });

  it("a final refusal does not block the punches after it, and stays visible with the server's reason", async () => {
    const sent: string[] = [];
    activate(A, async (q) => {
      if (q.client_id === "refused-1") throw new ApiError(422, "outside_geofence", "far", { distance_m: 350, radius_m: 200 });
      sent.push(q.client_id);
    });
    await enqueue(punch(A, "in", "refused-1"));
    await enqueue(punch(A, "in", "accepted-1"));
    await idle();
    expect(sent).toEqual(["accepted-1"]);
    expect(outboxView().refused[0]).toMatchObject({ client_id: "refused-1", refusal: { status: 422, code: "outside_geofence", details: { distance_m: 350 } } });
    // Still there after a restart, until the employee removes it.
    __resetOutboxForTests();
    activate(A, async () => undefined);
    await loadOutbox();
    expect(ids(outboxView().refused)).toEqual(["refused-1"]);
    await dismiss("refused-1");
    expect(ids(await stored())).not.toContain("refused-1");
  });

  it("an unsent punch cannot be dismissed", async () => {
    await enqueue(punch(A, "in", "keep-0001"));
    await dismiss("keep-0001");
    expect(ids(await stored())).toEqual(["keep-0001"]);
  });

  it("a punch saved while a pass is running is not lost and goes in the same run", async () => {
    const s = manualSender();
    activate(A, s.send);
    await enqueue(punch(A, "in", "during-01"));
    await tick();
    expect(s.calls).toHaveLength(1);
    const second = enqueue(punch(A, "out", "during-02")); // saved while the first is in flight
    await second;
    expect(ids(await stored())).toEqual(["during-01", "during-02"]);
    s.calls[0].resolve();
    await tick();
    expect(s.calls.map((c) => c.q.client_id)).toEqual(["during-01", "during-02"]);
    s.calls[1].resolve();
    await tick();
    await idle();
    expect((await stored()).map((i) => [i.client_id, i.status])).toEqual([["during-01", "sent"], ["during-02", "sent"]]);
  });

  it("a trigger during a pass is not lost: one more pass runs after it", async () => {
    const s = manualSender();
    activate(A, s.send);
    await enqueue(punch(A, "in", "coalesce1"));
    await tick();
    const again = flush(); // e.g. the network came back while the first attempt was failing
    void flush();
    s.calls[0].reject(netError());
    await tick();
    expect(s.calls).toHaveLength(2); // retried at once, without waiting for the backoff
    s.calls[1].resolve();
    await again;
    expect(outboxView()).toMatchObject({ unsent: 0, syncing: false });
    expect(s.calls).toHaveLength(2);
  });

  it("retries by itself with a growing delay, capped at five minutes", async () => {
    let calls = 0;
    activate(A, async () => {
      calls++;
      throw new ApiError(503, "http_error", "down");
    });
    await idle();
    await enqueue(punch(A));
    await idle();
    expect(calls).toBe(1);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(calls).toBe(2);
    await jest.advanceTimersByTimeAsync(4_000);
    expect(calls).toBe(3);
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(calls).toBeGreaterThan(12); // still trying an hour later, every 2.5-5 min
    expect(calls).toBeLessThan(40);
    expect(outboxView().items[0].status).toBe("pending");
  });

  it("backoff grows and stays within its bounds", () => {
    expect(backoffMs(1, () => 0)).toBe(1_000);
    expect(backoffMs(1, () => 1)).toBe(2_000);
    expect(backoffMs(4, () => 1)).toBe(16_000);
    expect(backoffMs(50, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(backoffMs(50, () => 0)).toBe(BACKOFF_CAP_MS / 2);
  });

  it("knows which errors are final", () => {
    expect(classify(netError())).toBe("retry");
    expect(classify(new SyntaxError("Unexpected token < in JSON"))).toBe("retry"); // captive portal page
    for (const s of [500, 502, 503, 504, 408, 425, 429]) expect(classify(new ApiError(s, "x", ""))).toBe("retry");
    expect(classify(new ApiError(401, "unauthorized", ""))).toBe("needs_login");
    expect(classify(new ApiError(403, "http_error", "Forbidden"))).toBe("retry"); // not Waqti speaking
    expect(classify(new ApiError(404, "http_error", "Not Found"))).toBe("retry");
    expect(classify(new ApiError(403, "self_service_disabled", ""))).toBe("refused");
    expect(classify(new ApiError(409, "client_id_conflict", ""))).toBe("refused");
    expect(classify(new ApiError(422, "outside_geofence", ""))).toBe("refused");
    expect(classify(new ApiError(422, "position_required", ""))).toBe("refused");
  });
});

describe("live tap or queued send", () => {
  it("only the first attempt right after the tap is live; every retry and every later send is queued", async () => {
    const seen: [string, boolean][] = [];
    let up = false;
    activate(A, async (q, ctx) => {
      seen.push([q.client_id, ctx.queued]);
      if (!up) throw netError();
    });
    await idle();
    await enqueue({ ...punch(A, "in", "live-00001"), occurred_at: new Date().toISOString() });
    await idle();
    up = true;
    await flush();
    expect(seen).toEqual([["live-00001", false], ["live-00001", true]]);
  });

  it("a punch found on the phone at start, or sent long after the tap, is queued", async () => {
    const seen: [string, boolean][] = [];
    await enqueue({ ...punch(A, "in", "restart-01"), occurred_at: new Date().toISOString() });
    __resetOutboxForTests();
    let up = true;
    activate(A, async (q, ctx) => {
      if (!up) throw netError();
      seen.push([q.client_id, ctx.queued]);
    });
    await idle();
    // No network at the tap: the punch waits behind nothing, but its first real send comes long after.
    up = false;
    await enqueue({ ...punch(A, "out", "late-00001"), occurred_at: new Date().toISOString() });
    await idle();
    await enqueue({ ...punch(A, "in", "late-00002"), occurred_at: new Date().toISOString() }); // never attempted yet
    await idle();
    await jest.advanceTimersByTimeAsync(LIVE_WINDOW_MS + 1_000);
    up = true;
    await flush();
    expect(seen).toEqual([["restart-01", true], ["late-00001", true], ["late-00002", true]]);
  });

  it("sends the same time at every attempt", async () => {
    const times: string[] = [];
    let up = false;
    activate(A, async (q) => {
      times.push(q.occurred_at);
      if (!up) throw netError();
    });
    await idle();
    await enqueue(punch(A));
    await idle();
    up = true;
    await flush();
    expect(new Set(times).size).toBe(1);
    expect(times).toHaveLength(2);
  });
});

describe("position", () => {
  it("waits for the position, then sends with it", async () => {
    const bodies: Item[] = [];
    activate(A, async (q) => void bodies.push(q));
    const { item } = await enqueue(punch(A), { awaitingFix: true });
    await idle();
    expect(bodies).toHaveLength(0);
    await release(item.client_id, { latitude: 35.77, longitude: 10.82, accuracy_m: 12 });
    await idle();
    expect(bodies[0]).toMatchObject({ latitude: 35.77, longitude: 10.82, accuracy_m: 12 });
  });

  it("leaves without a position if none comes, or if the app was killed while waiting", async () => {
    const sent: string[] = [];
    activate(A, async (q) => void sent.push(q.client_id));
    await enqueue(punch(A, "in", "no-fix-001"), { awaitingFix: true });
    await jest.advanceTimersByTimeAsync(FIX_WAIT_MS + 10);
    expect(sent).toEqual(["no-fix-001"]);

    await enqueue(punch(A, "out", "no-fix-002"), { awaitingFix: true });
    __resetOutboxForTests();
    activate(A, async (q) => void sent.push(q.client_id));
    await loadOutbox();
    await idle();
    expect(sent).toEqual(["no-fix-001", "no-fix-002"]);
  });
});

describe("storage", () => {
  it("keeps a copy of a queue it cannot read, reports it, and goes on working", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, '{"v":2,"items":[{"client_id":"lost-0001","scope":"x"');
    await loadOutbox();
    expect(outboxView().storageProblem).toBe("corrupt");
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
    expect(keys).toHaveLength(1);
    expect(await AsyncStorage.getItem(keys[0])).toContain("lost-0001");
    await enqueue(punch(A, "in", "after-bad1"));
    expect(ids(await stored())).toEqual(["after-bad1"]);
  });

  it("keeps the readable punches of a partly damaged queue", async () => {
    const good = { ...punch(A, "in", "good-0001"), status: "pending", attempts: 2 };
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify({ v: 2, items: [good, { client_id: "bad-00001" }, null] }));
    activate(A, async () => {
      throw netError();
    });
    await loadOutbox();
    expect(outboxView().storageProblem).toBe("corrupt");
    expect(outboxView().items[0]).toMatchObject({ client_id: "good-0001", attempts: 2 });
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
    expect(await AsyncStorage.getItem(keys[0])).toContain("bad-00001");
  });

  it("does not erase a queue it could not read at start", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify({ v: 2, items: [{ ...punch(A, "in", "unread-01"), status: "pending", attempts: 0 }] }));
    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error("storage busy"));
    await loadOutbox();
    expect(outboxView().storageProblem).toBe("read");
    await enqueue(punch(A, "out", "unread-02"));
    expect(ids(await stored())).toEqual(["unread-01", "unread-02"]);
    expect(outboxView().storageProblem).toBeNull();
  });

  it("migrates the v1 queue to the account that is signed in", async () => {
    await AsyncStorage.setItem(
      OUTBOX_KEY_V1,
      JSON.stringify([
        { client_id: "mab1cd-x1y2z3w4", direction: "in", occurred_at: "2026-12-19T07:00:00Z", latitude: 35.7, longitude: 10.8, status: "pending", attempts: 3 },
        { client_id: "mab1ce-x1y2z3w5", direction: "out", occurred_at: "2026-12-19T15:00:00Z", status: "failed", error: "outside_geofence", attempts: 1 },
      ]),
    );
    const sent: Item[] = [];
    activate(A, async (q) => void sent.push(q));
    await loadOutbox();
    await tick();
    await idle();
    expect(sent.map((q) => [q.client_id, q.scope, q.latitude])).toEqual([["mab1cd-x1y2z3w4", A, 35.7]]);
    expect(outboxView().refused[0]).toMatchObject({ client_id: "mab1ce-x1y2z3w5", scope: A, refusal: { code: "outside_geofence" } });
    expect(await AsyncStorage.getItem(OUTBOX_KEY_V1)).toBeNull();
    expect(await stored()).toHaveLength(2);
  });

  it("a damaged v1 queue is kept aside too", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY_V1, "[{oops");
    await loadOutbox();
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
    expect(await AsyncStorage.getItem(keys[0])).toBe("[{oops");
  });
});

describe("what the screen is told", () => {
  it("reports the outcome of a punch shortly after the tap", async () => {
    const s = manualSender();
    activate(A, s.send);
    const { item } = await enqueue(punch(A));
    const w = waitSettled(item.client_id, 6_000);
    await tick();
    s.calls[0].resolve({ id: "srv-9", local_date: "2026-12-19", local_min: 421 });
    expect(await w).toMatchObject({ status: "sent", server: { id: "srv-9", local_min: 421 } });
  });

  it("stops waiting when the network is slow: the punch is simply pending", async () => {
    const s = manualSender();
    activate(A, s.send);
    const { item } = await enqueue(punch(A));
    const w = waitSettled(item.client_id, 6_000);
    await jest.advanceTimersByTimeAsync(6_000);
    expect(await w).toMatchObject({ status: "pending" });
    s.calls[0].resolve();
    await tick();
  });

  it("forgets a confirmed punch once the server's list shows it", async () => {
    activate(A, async () => ({ id: "srv-42" }));
    await enqueue(punch(A, "in", "seen-0001"));
    await idle();
    expect(outboxView().items).toHaveLength(1);
    confirmSeen(["srv-42"]);
    await tick();
    expect(await stored()).toHaveLength(0);
  });
});
