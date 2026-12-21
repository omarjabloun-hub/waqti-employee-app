import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError, createClient } from "../../vendor/api-client/index.ts";
import { demoFetch, resetDemo } from "../api/demo";
import { mondayOf, tunisNow } from "../lib/time";
import { CACHE_MAX_AGE_MS, CACHE_MAX_ENTRIES, CACHE_PREFIX, trimCache } from "../offline/storage";
import {
  BACKOFF_CAP_MS, BLOCKED_RETRY_MS, CLIENT_ID_RE, FIX_WAIT_MS, HELD_KEEP_MS, LEGACY_SCOPE, LIVE_DEADLINE_MS, LIVE_WINDOW_MS, SERVER_STUCK_LIMIT, STUCK_LIMIT, OUTBOX_CORRUPT_PREFIX, OUTBOX_KEY, OUTBOX_KEY_V1, SEND_DEADLINE_MS,
  __adoptForTests, __resetOutboxForTests, activate, authOk, backoffMs, classify, confirmSeen, deactivate, dismiss, enqueue, flush, loadOutbox, newClientId, outboxView, release,
  isAck, sane, toldSaved, unsentFor, waitSettled, whenIdle, type Item, type Sender,
} from "../offline/outbox";
import { __resetVaultForTests, isSealed, open } from "../offline/vault";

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

/** What is stored under a key, opened if it is sealed (native builds seal the queue: see offline/vault). */
const clearText = async (key: string) => {
  const raw = await AsyncStorage.getItem(key);
  return raw != null && isSealed(raw) ? open(key, raw) : raw;
};
const stored = async () => (JSON.parse((await clearText(OUTBOX_KEY)) ?? '{"items":[]}') as { items: Item[] }).items;
const ids = (items: Item[]) => items.map((i) => i.client_id);
const tick = () => jest.advanceTimersByTimeAsync(0);
/** What the server answers for a recorded punch, as far as the outbox looks at it. */
const ack = (q: Item) => ({ id: `srv-${q.client_id}`, direction: q.direction });
/** Given to `resolve` to answer with no body at all. */
const RAW = Symbol("raw");
/** A sender whose answers the test gives by hand. */
function manualSender() {
  const calls: { q: Item; ctx: { queued: boolean }; resolve: (v?: unknown) => void; reject: (e: unknown) => void }[] = [];
  // An answer given without a body is the server's punch for that request.
  const send: Sender = (q, ctx) => new Promise((resolve, reject) => calls.push({ q, ctx, resolve: (v) => resolve(v === RAW ? undefined : { ...ack(q), ...(v as object | undefined) }), reject }));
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
  __resetVaultForTests();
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
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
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
    activate(A, async (q) => (second.push(q.client_id), ack(q)));
    await loadOutbox();
    await idle();
    expect(second).toEqual(["midflight"]);
  });

  it("says so when the phone's storage refuses the write, and still tries to send", async () => {
    // Refused twice: the write, and the second try made after freeing the read cache.
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk full")).mockRejectedValueOnce(new Error("disk full"));
    const sent: string[] = [];
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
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
    // Made a moment ago, so this first send is a live one: it is given up sooner than a queued send.
    await jest.advanceTimersByTimeAsync(LIVE_DEADLINE_MS + 10);
    await idle();
    expect(outboxView()).toMatchObject({ syncing: false, unsent: 1, lastError: { kind: "timeout" } });
    expect(outboxView().nextRetryAt).not.toBeNull();
    await jest.advanceTimersByTimeAsync(2_100); // first backoff is 1-2 s
    expect(hung.calls).toHaveLength(2);
    expect(hung.calls[1].q.client_id).toBe("hung-0001");
    expect(hung.calls.map((c) => c.ctx.queued)).toEqual([false, true]);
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
      return ack(q);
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
    activate(A, async (q) => {
      if (!ok) throw new ApiError(401, "unauthorized", "");
      return ack(q);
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
    const closeB = activate(B, async (q) => (sentB.push(q.client_id), ack(q)));
    await enqueue(punch(B, "in", "of-b-0001"));
    await idle();
    await jest.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(sentB).toEqual(["of-b-0001"]);
    expect(outboxView()).toMatchObject({ scope: B, others: 2 });
    expect(ids(outboxView().items)).toEqual(["of-b-0001"]); // B does not even see A's punches
    expect(await unsentFor(A)).toBe(2);
    closeB();
    // A signs in again on this phone: its punches go, with its own sender.
    activate(A, async (q) => (sentA.push(q.client_id), ack(q)));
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
    activate(B, async (q) => (sentB.push(q.client_id), ack(q))); // A signs out, B signs in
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
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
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
      return ack(q);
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
      return ack(q);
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
      throw netError();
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
    // Not Waqti speaking (a proxy, a captive portal, a wrong path): never final, never "sign in again".
    expect(classify(new ApiError(403, "http_error", "Forbidden"))).toBe("stuck");
    expect(classify(new ApiError(404, "http_error", "Not Found"))).toBe("stuck");
    expect(classify(new ApiError(405, "http_error", "Method Not Allowed"))).toBe("stuck");
    expect(classify(new ApiError(401, "http_error", "Unauthorized"))).toBe("stuck");
    expect(classify(new ApiError(502, "http_error", "Bad Gateway"))).toBe("retry");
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
      return ack(q);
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
      return ack(q);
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
      return ack(q);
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
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
    await enqueue(punch(A, "in", "no-fix-001"), { awaitingFix: true });
    await jest.advanceTimersByTimeAsync(FIX_WAIT_MS + 10);
    expect(sent).toEqual(["no-fix-001"]);

    await enqueue(punch(A, "out", "no-fix-002"), { awaitingFix: true });
    __resetOutboxForTests();
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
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
    expect(await clearText(keys[0])).toContain("lost-0001");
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
    expect(await clearText(keys[0])).toContain("bad-00001");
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
    activate(A, async (q) => (sent.push(q), ack(q)), { claimLegacy: true });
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
    expect(await clearText(keys[0])).toBe("[{oops");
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
    activate(A, async (q) => ({ id: "srv-42", direction: q.direction }));
    await enqueue(punch(A, "in", "seen-0001"));
    await idle();
    expect(outboxView().items).toHaveLength(1);
    confirmSeen(["srv-42"]);
    await tick();
    expect(await stored()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Hardening after review. Each block names the finding it guards.

describe("B1: a punch the server keeps for the manager to validate", () => {
  const heldAck = (q: Item) => ({ ...ack(q), voided_at: "2026-12-19T08:00:00Z", fix_request_id: "fix-1", flags: ["time_adjusted"], local_date: "2026-12-15", local_min: 480 });

  it("is not 'sent': it gets its own state, is no longer unsent, and is not retried", async () => {
    let calls = 0;
    activate(A, async (q) => (calls++, heldAck(q)));
    await enqueue(punch(A, "in", "held-0001"));
    await idle();
    expect(outboxView()).toMatchObject({ unsent: 0, needsLogin: false });
    expect(outboxView().held[0]).toMatchObject({ client_id: "held-0001", status: "held", server: { voided: true, fix_request_id: "fix-1", local_min: 480 } });
    await flush({ manual: true });
    expect(calls).toBe(1);
    expect((await stored())[0].status).toBe("held");
  });

  it("stays visible after a restart, can be removed by the employee, and goes by itself after two weeks", async () => {
    activate(A, async (q) => heldAck(q));
    await enqueue(punch(A, "in", "held-0002"));
    await enqueue(punch(A, "out", "held-0003"));
    await idle();
    __resetOutboxForTests();
    activate(A, async (q) => ack(q));
    await loadOutbox();
    expect(ids(outboxView().held)).toEqual(["held-0002", "held-0003"]);
    await dismiss("held-0002");
    expect(ids(await stored())).toEqual(["held-0003"]);
    confirmSeen(["held-0003"]); // its correction request was decided
    await tick();
    expect(await stored()).toHaveLength(0);
    await enqueue(punch(A, "in", "held-0004"));
    deactivate();
    activate(A, async (q) => heldAck(q));
    await idle();
    jest.setSystemTime(Date.now() + HELD_KEEP_MS + 60_000);
    __resetOutboxForTests();
    await loadOutbox();
    expect(await stored()).toHaveLength(0);
  });

  it("a punch voided on the server without a correction request is not 'held'", async () => {
    activate(A, async (q) => ({ ...ack(q), voided_at: "2026-12-19T08:00:00Z", fix_request_id: null }));
    await enqueue(punch(A, "in", "voided-001"));
    await idle();
    expect(outboxView().items[0]).toMatchObject({ status: "sent", server: { voided: true } });
  });
});

describe("S2: live only while the employee is still waiting for the answer", () => {
  it("once the screen has said 'saved on the phone', the punch only ever goes as queued", async () => {
    const s = manualSender();
    await enqueue({ ...punch(A, "in", "told-00001"), occurred_at: new Date().toISOString() });
    toldSaved("told-00001"); // no network, the screen did not wait
    activate(A, s.send);
    await tick();
    await tick();
    expect(s.calls.map((c) => c.ctx.queued)).toEqual([true]);
  });

  it("telling the employee while the live send is still out ends the wait: the retry is queued", async () => {
    const s = manualSender();
    activate(A, s.send);
    await idle();
    await enqueue({ ...punch(A, "in", "told-00002"), occurred_at: new Date().toISOString() });
    await tick();
    expect(s.calls.map((c) => c.ctx.queued)).toEqual([false]);
    toldSaved("told-00002");
    await tick();
    expect(outboxView().items[0]).toMatchObject({ status: "pending", attempts: 1, last_error: { kind: "timeout" } });
    // The live request's own answer, arriving late, changes nothing: a refusal of it is not shown.
    s.calls[0].reject(new ApiError(409, "already_clocked_in", ""));
    await jest.advanceTimersByTimeAsync(2_100);
    expect(s.calls.map((c) => c.ctx.queued)).toEqual([false, true]);
    expect(outboxView().items[0].status).toBe("pending");
    s.calls[1].resolve();
    await tick();
    expect(outboxView().items[0].status).toBe("sent");
  });

  it("a live send is given up after a few seconds, well before the screen's patience ends", async () => {
    const s = manualSender();
    activate(A, s.send);
    await idle();
    await enqueue({ ...punch(A, "in", "slow-00001"), occurred_at: new Date().toISOString() });
    await tick();
    await jest.advanceTimersByTimeAsync(LIVE_DEADLINE_MS - 100);
    expect(outboxView().items[0].attempts).toBe(0);
    await jest.advanceTimersByTimeAsync(200);
    expect(outboxView().items[0]).toMatchObject({ attempts: 1, status: "pending" });
    expect(LIVE_DEADLINE_MS).toBeLessThan(SEND_DEADLINE_MS);
  });

  it("the live window is the server's own: 60 seconds from the tap", async () => {
    expect(LIVE_WINDOW_MS).toBe(60_000);
    const s = manualSender();
    let up = false;
    activate(A, (q, ctx) => (up ? s.send(q, ctx) : Promise.reject(netError())));
    await idle();
    // Held back behind a punch that cannot leave for longer than the window: no longer live when its turn comes.
    await enqueue({ ...punch(A, "in", "window-000"), occurred_at: new Date().toISOString() });
    await enqueue({ ...punch(A, "out", "window-001"), occurred_at: new Date().toISOString() });
    await idle();
    await jest.advanceTimersByTimeAsync(LIVE_WINDOW_MS + 1_000);
    up = true;
    void flush();
    await tick();
    s.calls[0].resolve();
    await tick();
    expect(s.calls.map((c) => [c.q.client_id, c.ctx.queued])).toEqual([["window-000", true], ["window-001", true]]);
    s.calls[1].resolve();
    await tick();
  });

  it("is not live while an older punch of the account is still on the phone", async () => {
    await AsyncStorage.setItem(
      OUTBOX_KEY,
      JSON.stringify({ v: 2, items: [{ ...punch(A, "in", "older-blocked"), status: "blocked", attempts: 5, blocked: { reason: "http", status: 404, at: "2026-12-19T07:10:00Z" } }] }),
    );
    const seen: [string, boolean][] = [];
    activate(A, async (q, ctx) => {
      seen.push([q.client_id, ctx.queued]);
      if (q.client_id === "older-blocked") throw new ApiError(404, "http_error", "Not Found");
      return ack(q);
    });
    await idle();
    seen.length = 0;
    await enqueue({ ...punch(A, "out", "newer-0001"), occurred_at: new Date().toISOString() });
    await idle();
    expect(seen[0]).toEqual(["newer-0001", true]);
  });
});

describe("S5: stored punches are checked, and a punch that cannot get through does not block the others for ever", () => {
  it("checks what it reads from storage", () => {
    const ok = { client_id: "valid-0001", scope: A, direction: "in", occurred_at: "2026-12-19T07:00:00Z" };
    expect(sane(ok)).toMatchObject({ status: "pending", attempts: 0, clock_offset_ms: 0 });
    expect(sane(null)).toBeNull();
    expect(sane({ ...ok, direction: "sideways" })).toBeNull();
    expect(sane({ ...ok, occurred_at: "yesterday" })).toBeNull();
    expect(sane({ ...ok, scope: "" })).toBeNull();
    // A position or an uptime reading that makes no sense is dropped; the punch is kept.
    expect(sane({ ...ok, latitude: "35", longitude: 10 })).toMatchObject({ latitude: undefined, longitude: undefined });
    expect(sane({ ...ok, latitude: 135, longitude: 10, accuracy_m: 5 })).toMatchObject({ latitude: undefined, accuracy_m: undefined });
    expect(sane({ ...ok, mono_ms: -5, boot_id: "b" })).toMatchObject({ mono_ms: undefined, boot_id: undefined });
    expect(sane({ ...ok, mono_ms: 5 })).toMatchObject({ mono_ms: undefined });
    expect(sane({ ...ok, status: "exploded", attempts: -3 })).toMatchObject({ status: "pending", attempts: 0 });
    // An id the server would not accept: kept as evidence, visible, never sent.
    expect(sane({ ...ok, client_id: "bad id!" })).toMatchObject({ client_id: "bad id!", status: "blocked", blocked: { reason: "invalid" } });
    expect(sane({ ...ok, client_id: undefined })).toMatchObject({ status: "blocked", blocked: { reason: "invalid" } });
  });

  it("a stored punch with an unusable id is shown as blocked, is never sent, and does not hold back the next one", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify({ v: 2, items: [{ ...punch(A, "in", "x y"), status: "pending", attempts: 0 }, { ...punch(A, "out", "fine-0001"), status: "pending", attempts: 0 }] }));
    const sent: string[] = [];
    activate(A, async (q) => (sent.push(q.client_id), ack(q)));
    await idle();
    await flush({ manual: true });
    expect(sent).toEqual(["fine-0001"]);
    expect(outboxView().blocked[0]).toMatchObject({ client_id: "x y", blocked: { reason: "invalid" } });
    expect(outboxView().unsent).toBe(1);
    await dismiss("x y");
    expect(ids(await stored())).toContain("x y"); // evidence: cannot be removed by hand
  });

  it("a 404 without Waqti's envelope is tried a few times, then set aside so the queue moves on", async () => {
    const tried: string[] = [];
    let fixed = false;
    activate(A, async (q) => {
      tried.push(q.client_id);
      if (q.client_id === "stuck-0001" && !fixed) throw new ApiError(404, "http_error", "Not Found");
      return ack(q);
    });
    await idle();
    await enqueue(punch(A, "in", "stuck-0001"));
    await enqueue(punch(A, "out", "after-0001"));
    await idle();
    // While it is being retried, nothing overtakes it.
    expect(new Set(tried)).toEqual(new Set(["stuck-0001"]));
    expect(outboxView().lastError).toMatchObject({ kind: "server", status: 404 });
    await jest.advanceTimersByTimeAsync(5 * 60_000);
    expect(tried.filter((x) => x === "stuck-0001").length).toBeGreaterThanOrEqual(STUCK_LIMIT);
    expect(tried).toContain("after-0001");
    expect(outboxView().blocked[0]).toMatchObject({ client_id: "stuck-0001", status: "blocked", blocked: { reason: "http", status: 404 } });
    expect(outboxView().unsent).toBe(1); // still counted as not sent
    // It cannot be removed by hand, survives a restart, and goes by itself once the server accepts it.
    await dismiss("stuck-0001");
    expect((await stored()).find((i) => i.client_id === "stuck-0001")).toMatchObject({ status: "blocked" });
    fixed = true;
    await jest.advanceTimersByTimeAsync(BLOCKED_RETRY_MS + 1_000);
    await idle();
    expect(outboxView()).toMatchObject({ unsent: 0, blocked: [] });
    expect((await stored()).find((i) => i.client_id === "stuck-0001")).toMatchObject({ status: "sent" });
  });

  it("a blocked punch is tried again when another punch gets through, and on 'sync now'", async () => {
    await AsyncStorage.setItem(
      OUTBOX_KEY,
      JSON.stringify({ v: 2, items: [{ ...punch(A, "in", "parked-001"), status: "blocked", attempts: 5, stuck: 5, blocked: { reason: "http", status: 405, at: "2026-12-19T07:10:00Z" } }] }),
    );
    const tried: string[] = [];
    let fixed = false;
    activate(A, async (q) => {
      tried.push(q.client_id);
      if (q.client_id === "parked-001" && !fixed) throw new ApiError(405, "http_error", "Method Not Allowed");
      return ack(q);
    });
    await idle();
    expect(tried).toEqual(["parked-001"]); // once at start
    await enqueue(punch(A, "out", "moving-001"));
    await idle();
    expect(tried).toEqual(["parked-001", "moving-001", "parked-001"]); // once more, after a punch got through
    expect(outboxView().blocked).toHaveLength(1);
    fixed = true;
    await flush({ manual: true });
    expect(outboxView()).toMatchObject({ unsent: 0, blocked: [] });
  });

  it("a server that keeps answering 5xx to one punch ends up setting it aside too, much later", async () => {
    let calls = 0;
    activate(A, async (q) => {
      if (q.client_id === "poison-001") {
        calls++;
        throw new ApiError(500, "internal", "boom");
      }
      return ack(q);
    });
    await idle();
    await enqueue(punch(A, "in", "poison-001"));
    await enqueue(punch(A, "out", "healthy-01"));
    await idle();
    await jest.advanceTimersByTimeAsync(4 * 60_000);
    expect(outboxView().blocked).toHaveLength(0); // minutes of 5xx are an outage, not a verdict
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(calls).toBeGreaterThanOrEqual(SERVER_STUCK_LIMIT);
    expect(outboxView().blocked[0]).toMatchObject({ client_id: "poison-001", blocked: { reason: "server", status: 500 } });
    expect((await stored()).find((i) => i.client_id === "healthy-01")).toMatchObject({ status: "sent" });
  });

  it("network failures never set a punch aside", async () => {
    activate(A, async () => {
      throw netError();
    });
    await idle();
    await enqueue(punch(A, "in", "nonet-0001"));
    await idle();
    await jest.advanceTimersByTimeAsync(6 * 3600_000);
    expect(outboxView()).toMatchObject({ blocked: [], unsent: 1 });
    expect(outboxView().items[0].status).toBe("pending");
  });
});

describe("S6: waiting for a sign-in", () => {
  it("goes on by itself as soon as the session works again", async () => {
    let ok = false;
    const sent: string[] = [];
    activate(A, async (q) => {
      if (!ok) throw new ApiError(401, "unauthorized", "expired");
      sent.push(q.client_id);
      return ack(q);
    });
    await enqueue(punch(A, "in", "relog-0001"));
    await idle();
    expect(outboxView().needsLogin).toBe(true);
    authOk(B); // another account's session says nothing about this one
    await idle();
    expect(outboxView().needsLogin).toBe(true);
    ok = true;
    authOk(A); // a read just succeeded with this account's token
    await tick();
    await idle();
    expect(sent).toEqual(["relog-0001"]);
    expect(outboxView()).toMatchObject({ needsLogin: false, unsent: 0 });
  });

  it("a 401 that is not Waqti's own does not ask the employee to sign in again", async () => {
    activate(A, async () => {
      throw new ApiError(401, "http_error", "Unauthorized"); // a proxy on the way
    });
    await idle();
    await enqueue(punch(A, "in", "proxy-0001"));
    await idle();
    expect(outboxView()).toMatchObject({ needsLogin: false, unsent: 1 });
    expect(outboxView().items[0]).toMatchObject({ status: "pending", last_error: { kind: "server", status: 401 } });
  });
});

describe("S7: a 2xx is a confirmation only when it is this punch", () => {
  it("knows an acknowledgement from anything else", () => {
    expect(isAck({ id: "p1", direction: "in" }, { direction: "in" })).toBe(true);
    expect(isAck({ id: "p1", direction: "out" }, { direction: "in" })).toBe(false);
    expect(isAck({ direction: "in" }, { direction: "in" })).toBe(false);
    expect(isAck({ id: "", direction: "in" }, { direction: "in" })).toBe(false);
    expect(isAck({ ok: true }, { direction: "in" })).toBe(false);
    expect(isAck(undefined, { direction: "in" })).toBe(false);
    expect(isAck("<html>", { direction: "in" })).toBe(false);
  });

  it("does not mark a punch sent on an empty, foreign or mismatched 2xx; it is retried, then set aside", async () => {
    const answers: unknown[] = [undefined, { ok: true }, { id: "p9", direction: "out" }];
    let n = 0;
    activate(A, async () => answers[n++ % answers.length]);
    await idle();
    await enqueue(punch(A, "in", "notack-001"));
    await idle();
    expect(outboxView().items[0]).toMatchObject({ status: "pending", attempts: 1, last_error: { kind: "answer" } });
    await jest.advanceTimersByTimeAsync(5 * 60_000);
    expect(outboxView().blocked[0]).toMatchObject({ client_id: "notack-001", blocked: { reason: "answer" } });
    expect((await stored())[0].status).toBe("blocked");
  });
});

describe("S1: punches follow their account when its name on the phone changes", () => {
  const NEW = "v3|https://a.example|tenant-1|user-a";

  it("brings punches stored under the account's earlier names to its name of today, and nobody else's", async () => {
    await AsyncStorage.setItem(
      OUTBOX_KEY,
      JSON.stringify({
        v: 2,
        items: [
          { ...punch("https://a.example|emp-a", "in", "old-emp-001"), status: "pending", attempts: 0 },
          { ...punch("https://a.example|user-a", "out", "old-user-01"), status: "needs_login", attempts: 1 },
          { ...punch("https://a.example|emp-b", "in", "other-0001"), status: "pending", attempts: 0 },
        ],
      }),
    );
    const sent: [string, string][] = [];
    activate(NEW, async (q) => (sent.push([q.client_id, q.scope]), ack(q)), { alias: (s) => s === "https://a.example|emp-a" || s === "https://a.example|user-a" });
    await idle();
    await tick();
    await idle();
    expect(sent).toEqual([["old-emp-001", NEW], ["old-user-01", NEW]]);
    const s = await stored();
    expect(s.find((i) => i.client_id === "old-emp-001")).toMatchObject({ scope: NEW, scope_was: "https://a.example|emp-a", status: "sent" });
    expect(s.find((i) => i.client_id === "other-0001")).toMatchObject({ scope: "https://a.example|emp-b", status: "pending" });
    expect(outboxView().others).toBe(1);
  });

  it("N3: the demo never takes punches of the first format, so leaving the demo cannot delete them", async () => {
    await AsyncStorage.setItem(OUTBOX_KEY_V1, JSON.stringify([{ client_id: "v1-real-0001", direction: "in", occurred_at: "2026-12-19T07:00:00Z", status: "pending", attempts: 0 }]));
    const sentDemo: string[] = [];
    activate("demo", async (q) => (sentDemo.push(q.client_id), ack(q)));
    await idle();
    expect(sentDemo).toEqual([]);
    expect((await stored())[0]).toMatchObject({ client_id: "v1-real-0001", scope: LEGACY_SCOPE, status: "pending" });
    // A real account then takes it.
    const sent: string[] = [];
    activate(NEW, async (q) => (sent.push(q.client_id), ack(q)), { claimLegacy: true });
    await idle();
    await tick();
    await idle();
    expect(sent).toEqual(["v1-real-0001"]);
  });
});

describe("S8: two tabs of the web preview share one queue", () => {
  it("a tab re-reads before it writes: the other tab's punches are kept, and the copy that went further wins", async () => {
    __resetOutboxForTests({ crossTab: true });
    activate(A, async () => {
      throw netError();
    });
    await enqueue(punch(A, "in", "tab-one-01"));
    await enqueue(punch(A, "out", "tab-both-1"));
    await idle();
    // The other tab: it saw tab-both-1 and got it confirmed, and it has a punch of its own.
    const other = JSON.parse((await clearText(OUTBOX_KEY))!) as { items: Item[] };
    await AsyncStorage.setItem(
      OUTBOX_KEY,
      JSON.stringify({
        v: 2,
        rev: "other-tab.7",
        items: [{ ...other.items[1], status: "sent", server: { id: "srv-b", at: new Date().toISOString() } }, { ...punch(A, "in", "tab-two-01"), status: "pending", attempts: 0, device_at: "x", clock_offset_ms: 0 }],
      }),
    );
    await enqueue(punch(A, "break_start", "tab-one-02")); // this tab writes again
    const s = await stored();
    expect(ids(s).sort()).toEqual(["tab-both-1", "tab-one-01", "tab-one-02", "tab-two-01"]);
    expect(s.find((i) => i.client_id === "tab-both-1")).toMatchObject({ status: "sent" });
    expect(ids(outboxView().items)).toContain("tab-two-01");
  });

  it("adopts what another tab wrote, without bringing back what this tab removed", async () => {
    __resetOutboxForTests({ crossTab: true });
    activate(A, async (q) => {
      if (q.direction === "in") throw new ApiError(409, "already_clocked_in", "");
      return ack(q);
    });
    await enqueue(punch(A, "in", "gone-00001"));
    await idle();
    const before = await clearText(OUTBOX_KEY);
    await dismiss("gone-00001");
    // The other tab had not seen the removal and writes its copy back, with a new punch.
    const theirs = JSON.parse(before!) as { items: Item[] };
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify({ v: 2, rev: "other-tab.3", items: [...theirs.items, { ...punch(A, "out", "theirs-001"), status: "sent", attempts: 1, device_at: "x", clock_offset_ms: 0, server: { id: "s", at: new Date().toISOString() } }] }));
    await __adoptForTests();
    expect(ids(outboxView().items)).toEqual(["theirs-001"]);
  });
});

describe("S9 / N4: the phone's storage is full, or does not answer", () => {
  it("frees the read cache and writes the punch again", async () => {
    await AsyncStorage.setItem("waqti.cache.scope::week:2026-12-14", JSON.stringify({ data: { big: "x".repeat(1000) }, at: Date.now() }));
    await AsyncStorage.setItem("waqti.lang", "fr");
    await loadOutbox();
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("SQLITE_FULL"));
    const { durable } = await enqueue(punch(A, "in", "full-00001"));
    expect(durable).toBe(true);
    expect(ids(await stored())).toEqual(["full-00001"]);
    expect(outboxView().storageProblem).toBeNull();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.some((k) => k.startsWith("waqti.cache."))).toBe(false); // the cache made room
    expect(keys).toContain("waqti.lang"); // nothing else was touched
  });

  it("reports it when even that does not help; the punch stays in memory and is still sent", async () => {
    await loadOutbox();
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("full")).mockRejectedValueOnce(new Error("full"));
    const { durable } = await enqueue(punch(A, "in", "full-00002"));
    expect(durable).toBe(false);
    expect(outboxView().storageProblem).toBe("write");
    expect(outboxView().unsent).toBe(0); // nobody signed in
    expect(await unsentFor(A)).toBe(1);
  });

  it("a write that never answers is given up: the screen is told, nothing waits for ever, and the state is written again later", async () => {
    await loadOutbox();
    let release: () => void = () => undefined;
    (AsyncStorage.setItem as jest.Mock)
      .mockImplementationOnce(() => new Promise<void>((r) => (release = r)))
      .mockImplementationOnce(() => new Promise<void>(() => undefined));
    const p = enqueue(punch(A, "in", "hang-00001"));
    await jest.advanceTimersByTimeAsync(60_000);
    expect((await p).durable).toBe(false);
    expect(outboxView().storageProblem).toBe("write");
    // The storage wakes up: whatever that late write put there, the current state is written over it.
    release();
    await tick();
    await tick();
    expect(ids(await stored())).toEqual(["hang-00001"]);
    expect(outboxView().storageProblem).toBeNull();
  });
});

describe("N5: what is known before the storage has been read", () => {
  it("says it has not loaded yet, then that it has", async () => {
    expect(outboxView().loaded).toBe(false);
    await loadOutbox();
    activate(A, async (q) => ack(q));
    await idle();
    expect(outboxView().loaded).toBe(true);
  });
});

describe("S9: the read cache does not grow for ever", () => {
  it("drops old, unreadable and surplus copies at start, and nothing that is not a cached copy", async () => {
    const now = Date.now();
    const day = 24 * 3600_000;
    await AsyncStorage.setItem(`${CACHE_PREFIX}s::week:fresh`, JSON.stringify({ data: 1, at: now - day }));
    await AsyncStorage.setItem(`${CACHE_PREFIX}s::week:old`, JSON.stringify({ data: 1, at: now - CACHE_MAX_AGE_MS - day }));
    await AsyncStorage.setItem(`${CACHE_PREFIX}s::week:broken`, "{oops");
    for (let i = 0; i < CACHE_MAX_ENTRIES + 5; i++) await AsyncStorage.setItem(`${CACHE_PREFIX}s::plan:${i}`, JSON.stringify({ data: i, at: now - 2 * day - i * 1000 }));
    await enqueue(punch(A, "in", "kept-00001"));
    expect(await trimCache(now)).toBe(2 + 6);
    const keys = await AsyncStorage.getAllKeys();
    expect(keys).toContain(`${CACHE_PREFIX}s::week:fresh`);
    expect(keys).not.toContain(`${CACHE_PREFIX}s::week:old`);
    expect(keys).not.toContain(`${CACHE_PREFIX}s::week:broken`);
    expect(keys.filter((k) => k.startsWith(CACHE_PREFIX))).toHaveLength(CACHE_MAX_ENTRIES);
    expect(keys).toContain(`${CACHE_PREFIX}s::plan:0`); // the newest stay
    expect(keys).not.toContain(`${CACHE_PREFIX}s::plan:${CACHE_MAX_ENTRIES + 4}`);
    expect(ids(await stored())).toEqual(["kept-00001"]);
  });
});
