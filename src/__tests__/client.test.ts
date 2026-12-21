import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError } from "../../vendor/api-client/index.ts";
import { REQUEST_TIMEOUT_MS } from "../api/http";
import { classify } from "../offline/outbox";
import { __resetClockForTests, clockOffset, noteServerTime, setClockOrigin, SKEW_MAX_AGE_MS } from "../offline/serverClock";
import { makeClient, newEpoch, punchSender, scopeOf, TOKEN_KEY, type Session } from "../state/client";

const mockVault: { store: Record<string, string>; gate: Promise<void> | null } = { store: {}, gate: null };
jest.mock("../auth/secure", () => ({
  secure: {
    // Worst case on purpose: the read answers with whatever is stored when it completes.
    get: async (k: string) => {
      if (mockVault.gate) await mockVault.gate;
      return mockVault.store[k] ?? null;
    },
    set: async (k: string, v: string) => void (mockVault.store[k] = v),
    del: async (k: string) => void delete mockVault.store[k],
  },
}));
const vault = mockVault.store;

const S: Session = { mode: "server", url: "https://rh.example.tn", host: "rh.example.tn", provider: "dev" };
const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
let calls: { url: string; auth?: string; body?: Record<string, unknown> }[] = [];
function serve(answer: (n: number) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), auth: (init?.headers as Record<string, string>)?.authorization, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return answer(calls.length);
  }) as typeof fetch;
}

beforeEach(async () => {
  await AsyncStorage.clear();
  for (const k of Object.keys(vault)) delete vault[k];
  mockVault.gate = null;
  __resetClockForTests();
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("a request stays with its account", () => {
  it("a client made for account A never sends with the token of account B", async () => {
    vault[TOKEN_KEY] = "token-A";
    serve(() => json({ ok: true }));
    const a = makeClient(S, () => undefined);
    let open!: () => void;
    mockVault.gate = new Promise((r) => (open = r));
    const sending = punchSender(a)({ client_id: "a-punch-0001", scope: "A", direction: "in", occurred_at: "2026-12-21T07:00:00Z", device_at: "", clock_offset_ms: 0, status: "pending", attempts: 0 }, { queued: false });
    // While A's request is reading the token, A signs out and B signs in.
    newEpoch();
    vault[TOKEN_KEY] = "token-B";
    open();
    const err = await sending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(classify(err)).toBe("retry"); // the punch stays queued for A
    expect(calls).toHaveLength(0); // nothing left the phone
    mockVault.gate = null;
    await expect(a.me()).rejects.toBeInstanceOf(Error); // and A's client is dead for good
    expect(calls).toHaveLength(0);
  });

  it("scopes by server and employee; the demo has its own", () => {
    const me = { user_id: "u1", provider: "dev", email: null, tenant: null, role: null, employee_id: "e1" };
    expect(scopeOf(S, me)).toBe("https://rh.example.tn|e1");
    expect(scopeOf({ ...S, url: "https://autre.example.tn" }, me)).not.toBe(scopeOf(S, me));
    expect(scopeOf(S, { ...me, employee_id: "e2" })).not.toBe(scopeOf(S, me));
    expect(scopeOf({ mode: "demo" }, null)).toBe("demo");
    expect(scopeOf(S, null)).toBeNull();
    expect(scopeOf(null, me)).toBeNull();
  });
});

describe("requests", () => {
  it("sends a queued punch with the contract's fields only", async () => {
    vault[TOKEN_KEY] = "token-A";
    serve(() => json({ id: "p1" }));
    await punchSender(makeClient(S, () => undefined))({
      client_id: "contract-0001", scope: "A", direction: "out", occurred_at: "2026-12-21T16:00:00.000Z", device_at: "2026-12-21T15:00:00.000Z", clock_offset_ms: 3_600_000,
      latitude: 35.7, longitude: 10.8, accuracy_m: 9, mocked: false, status: "pending", attempts: 3,
    }, { queued: true });
    expect(calls[0].url).toBe("https://rh.example.tn/v1/me/punches");
    expect(calls[0].auth).toBe("Bearer token-A");
    expect(Object.keys(calls[0].body!).sort()).toEqual(["accuracy_m", "app_version", "client_id", "direction", "latitude", "longitude", "mocked", "occurred_at", "queued", "sent_at"]);
    expect(calls[0].body).toMatchObject({ client_id: "contract-0001", occurred_at: "2026-12-21T16:00:00.000Z", queued: true });
    expect(Math.abs(Date.parse(String(calls[0].body!.sent_at)) - Date.now())).toBeLessThan(5_000);
    expect(String(calls[0].body!.app_version).length).toBeLessThanOrEqual(32);
  });

  it("gives up a request that never answers", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    vault[TOKEN_KEY] = "token-A";
    serve(() => new Promise<Response>(() => undefined));
    const p = makeClient(S, () => undefined).me().catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    const err = await p;
    expect(err).not.toBeInstanceOf(ApiError);
    expect(classify(err)).toBe("retry");
    jest.useRealTimers();
  });

  it("reports a refused token, and a token that works again", async () => {
    vault[TOKEN_KEY] = "token-A";
    const seen: boolean[] = [];
    serve((n) => (n === 1 ? json({ error: { code: "unauthorized", message: "expired" } }, 401) : json({ user_id: "u" })));
    const api = makeClient(S, (ok) => seen.push(ok));
    const err = await api.me().catch((e: unknown) => e);
    expect(classify(err)).toBe("needs_login");
    await api.me();
    expect(seen).toEqual([false, true]);
  });
});

describe("the phone's clock against the server's", () => {
  const T = Date.parse("2026-12-21T08:00:00Z");
  it("ignores a small difference and corrects an obvious one", async () => {
    await setClockOrigin(S.url);
    noteServerTime(S.url, new Date(T + 20_000).toUTCString(), T, T + 200);
    expect(clockOffset(T + 1_000)).toBe(0);
    // The phone is an hour behind the server.
    noteServerTime(S.url, new Date(T + 3_600_000).toUTCString(), T, T + 200);
    expect(Math.abs(clockOffset(T + 1_000) - 3_600_000)).toBeLessThan(1_000);
  });

  it("stops trusting an old measure, one from another server, or one made after the phone's clock went back", async () => {
    await setClockOrigin(S.url);
    noteServerTime("https://autre.example.tn", new Date(T + 3_600_000).toUTCString(), T, T + 200);
    expect(clockOffset(T)).toBe(0);
    noteServerTime(S.url, new Date(T + 3_600_000).toUTCString(), T, T + 200);
    expect(clockOffset(T + SKEW_MAX_AGE_MS + 60_000)).toBe(0);
    expect(clockOffset(T - 3_600_000)).toBe(0);
    noteServerTime(S.url, null, T + 500, T + 700); // an answer without a Date header keeps the last measure
    expect(clockOffset(T + 1_000)).not.toBe(0);
    noteServerTime(S.url, new Date(T).toUTCString(), T, T + 30_000); // too slow to measure anything
    expect(clockOffset(T + 31_000)).not.toBe(0);
  });

  it("takes the measure from the client's answers", async () => {
    vault[TOKEN_KEY] = "token-A";
    await setClockOrigin(S.url);
    serve(() => json({ user_id: "u" }, 200, { date: new Date(Date.now() + 2 * 3_600_000).toUTCString() }));
    await makeClient(S, () => undefined).me();
    expect(Math.abs(clockOffset() - 2 * 3_600_000)).toBeLessThan(2_000);
  });
});
