import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError } from "../../vendor/api-client/index.ts";
import { REQUEST_TIMEOUT_MS } from "../api/http";
import { classify } from "../offline/outbox";
import { __resetClockForTests, clockOffset, noteServerTime, setClockOrigin, SKEW_MAX_AGE_MS } from "../offline/serverClock";
import { __resetNetForTests, __setLinkForTests, net, noteReach, onNetChange, PROBE_FIRST_MS, setServer, simulateOffline } from "../offline/net";
import { elapsedMs } from "../offline/uptime";
import { __resetVaultForTests, isSealed } from "../offline/vault";
import { SESSION_KEY, persistSignIn, restoreAccount } from "../state/account";
import { AUTH_KEY, LEGACY_TOKEN_KEY, legacyScopeMatcher, makeClient, newEpoch, punchSender, readAuth, scopeOf, serverOrigin, writeAuth, type Session } from "../state/client";

/** The uptime clock of the phone, as the test sets it (null: no such clock, as on the web). */
const mockUptime: { now: { ms: number; boot: string } | null } = { now: null };
jest.mock("../../modules/waqti-clock", () => ({ uptimeNow: () => mockUptime.now }));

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
const TENANT = { id: "tenant-1", name: "Atelier", slug: "a", edition: "essentiel", timezone: "Africa/Tunis", locale: "fr", external_org_id: null, created_at: "", clock_mode: "both" } as const;
const meA = { user_id: "user-a", provider: "dev", email: "a@example.tn", tenant: TENANT, role: "employee", employee_id: "emp-a" } as const;
const meB = { ...meA, user_id: "user-b", email: "b@example.tn", employee_id: "emp-b" } as const;
const SA = scopeOf(S, meA)!;
const SB = scopeOf(S, meB)!;
/** Account A is signed in on this phone. */
const signedInAsA = () => writeAuth("token-A", SA);
const clientA = (onAuth?: (ok: boolean) => void) => makeClient(S, { scope: SA, onAuth });
const item = (over: Record<string, unknown> = {}) => ({ client_id: "a-punch-0001", scope: SA, direction: "in" as const, occurred_at: "2026-12-21T07:00:00Z", device_at: "", clock_offset_ms: 0, status: "pending" as const, attempts: 0, ...over });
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
  __resetVaultForTests();
  mockUptime.now = null;
  __resetClockForTests();
  __resetNetForTests();
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("a request stays with its account", () => {
  it("a client made for account A never sends with the token of account B", async () => {
    await signedInAsA();
    serve(() => json({ ok: true }));
    const a = clientA();
    let open!: () => void;
    mockVault.gate = new Promise((r) => (open = r));
    const sending = punchSender(a)(item(), { queued: false });
    // While A's request is reading the token, A signs out and B signs in.
    newEpoch();
    await writeAuth("token-B", SB);
    open();
    const err = await sending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(classify(err)).toBe("retry"); // the punch stays queued for A
    expect(calls).toHaveLength(0); // nothing left the phone
    mockVault.gate = null;
    await expect(a.me()).rejects.toBeInstanceOf(Error); // and A's client is dead for good
    expect(calls).toHaveLength(0);
  });

  it("S1: the scope is server + company + user, whatever the employee link or the way the address was typed", () => {
    expect(SA).toBe("v3|https://rh.example.tn|tenant-1|user-a");
    // An administrator links (or relinks) the user to an employee record: same account, same punches.
    expect(scopeOf(S, { ...meA, employee_id: null })).toBe(SA);
    expect(scopeOf(S, { ...meA, employee_id: "emp-z" })).toBe(SA);
    // The same server, typed differently.
    for (const url of ["https://RH.Example.TN", "https://rh.example.tn/", "https://rh.example.tn:443", "https://rh.example.tn/waqti"]) expect(scopeOf({ ...S, url }, meA)).toBe(SA);
    // Another server, another company, another user: another account.
    expect(scopeOf({ ...S, url: "https://autre.example.tn" }, meA)).not.toBe(SA);
    expect(scopeOf({ ...S, url: "http://rh.example.tn" }, meA)).not.toBe(SA);
    expect(scopeOf(S, { ...meA, tenant: { ...TENANT, id: "tenant-2" } })).not.toBe(SA);
    expect(SB).not.toBe(SA);
    expect(scopeOf({ mode: "demo" }, null)).toBe("demo");
    expect(scopeOf(S, null)).toBeNull();
    expect(scopeOf(null, meA)).toBeNull();
    expect(serverOrigin("HTTPS://Rh.Example.tn:8443/x/")).toBe("https://rh.example.tn:8443");
  });

  it("S1: recognises the names earlier builds gave this account, and only this account", () => {
    const mine = legacyScopeMatcher(S, meA);
    expect(mine("https://rh.example.tn|emp-a")).toBe(true); // url + employee id
    expect(mine("https://rh.example.tn|user-a")).toBe(true); // url + user id (no employee linked yet)
    expect(mine("https://RH.example.tn/|emp-a")).toBe(true); // typed differently
    expect(mine("https://rh.example.tn|emp-b")).toBe(false);
    expect(mine("https://autre.example.tn|emp-a")).toBe(false);
    expect(mine(SB)).toBe(false);
    expect(mine("legacy")).toBe(false);
    expect(mine("demo")).toBe(false);
    expect(legacyScopeMatcher({ mode: "demo" }, meA)("https://rh.example.tn|emp-a")).toBe(false);
  });
});

describe("B2: the token is stored with its owner", () => {
  it("gives a stored token only to the account it belongs to", async () => {
    await signedInAsA();
    expect(await readAuth(SA)).toBe("token-A");
    expect(await readAuth(SB)).toBeNull();
    vault[AUTH_KEY] = "{broken";
    expect(await readAuth(SA)).toBeNull();
    // A bare token of an earlier build says nothing about its owner: never used.
    delete vault[AUTH_KEY];
    vault[LEGACY_TOKEN_KEY] = "token-of-who-knows";
    expect(await readAuth(SA)).toBeNull();
  });

  it("A's client sends nothing under B's token, even when B's token is what the phone holds", async () => {
    await writeAuth("token-B", SB); // the phone holds B's token...
    serve(() => json({ error: { code: "unauthorized", message: "no token" } }, 401));
    const seen: boolean[] = [];
    const err = await punchSender(clientA((ok) => seen.push(ok)))(item(), { queued: true }).catch((e: unknown) => e);
    // ...so A's queued punch leaves without any token, is answered 401 and waits for A to sign in.
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBeUndefined();
    expect(classify(err)).toBe("needs_login");
    expect(seen).toEqual([false]);
  });

  it("killed in the middle of signing in as B: at the next start A is back WITHOUT B's token", async () => {
    // A is signed in.
    serve(() => json(meA));
    await persistSignIn(S, "token-A");
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true });
    // B signs in on the same phone. The app dies after B's token is stored and before the session is.
    serve(() => json(meB));
    const setItem = AsyncStorage.setItem as jest.Mock;
    setItem.mockImplementationOnce(async (k: string) => {
      if (k === SESSION_KEY) throw new Error("killed");
    });
    await expect(persistSignIn(S, "token-B")).rejects.toThrow("killed");
    expect(JSON.parse(vault[AUTH_KEY])).toMatchObject({ token: "token-B", scope: SB });
    // Next start: the session on disk is still A's.
    const back = await restoreAccount();
    expect(back).toMatchObject({ scope: SA, hasToken: false, me: { user_id: "user-a" } });
    // A's queued punch is not sent as B.
    serve(() => json({ error: { code: "unauthorized", message: "" } }, 401));
    await punchSender(makeClient(back!.session, { scope: back!.scope }))(item(), { queued: true }).catch(() => undefined);
    expect(calls.every((c) => c.auth === undefined)).toBe(true);
    // B, for its part, is simply not signed in: its token is used by nobody until B signs in again.
    expect(await readAuth(SB)).toBe("token-B");
  });

  it("killed before the server said whose token it is: nothing on the phone has changed", async () => {
    serve(() => json(meA));
    await persistSignIn(S, "token-A");
    serve(() => Promise.reject(new TypeError("Network request failed")));
    await expect(persistSignIn(S, "token-B")).rejects.toBeInstanceOf(Error);
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true });
    expect(await readAuth(SA)).toBe("token-A");
  });

  it("asks who the token belongs to with the token in memory, then writes token and owner together", async () => {
    serve(() => json(meB));
    const { scope } = await persistSignIn(S, "token-B");
    expect(calls[0]).toMatchObject({ url: "https://rh.example.tn/v1/me", auth: "Bearer token-B" });
    expect(scope).toBe(SB);
    expect(JSON.parse(vault[AUTH_KEY])).toEqual({ v: 2, token: "token-B", scope: SB });
    expect(await restoreAccount()).toMatchObject({ scope: SB, hasToken: true });
  });

  it("an upgrade from a build that kept a bare token: the session is kept, the employee signs in once more", async () => {
    await AsyncStorage.setItem("waqti.session", JSON.stringify(S));
    await AsyncStorage.setItem("waqti.session.me", JSON.stringify(meA));
    vault[LEGACY_TOKEN_KEY] = "old-token";
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: false, session: { url: S.url } });
    expect(vault[LEGACY_TOKEN_KEY]).toBeUndefined();
  });

  it("an unreadable session starts signed out", async () => {
    await AsyncStorage.setItem(SESSION_KEY, "{oops");
    expect(await restoreAccount()).toBeNull();
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ session: { mode: "server", url: 5 }, me: meA }));
    expect(await restoreAccount()).toBeNull();
  });

  it("the session on the phone is sealed: no name, email or server can be read in it", async () => {
    serve(() => json(meA));
    await persistSignIn(S, "token-A");
    const raw = (await AsyncStorage.getItem(SESSION_KEY))!;
    expect(isSealed(raw)).toBe(true);
    for (const secret of ["a@example.tn", "user-a", "rh.example.tn", "Atelier"]) expect(raw + atob(raw.slice(4))).not.toContain(secret);
    __resetVaultForTests(); // the app is killed
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true, me: { email: "a@example.tn" } });
  });

  it("a session written in clear by an earlier build is read and sealed at the next start", async () => {
    await signedInAsA();
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ session: S, me: meA }));
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true });
    expect(isSealed((await AsyncStorage.getItem(SESSION_KEY))!)).toBe(true);
    __resetVaultForTests();
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true, me: { user_id: "user-a" } });
  });

  it("the key is gone (restore on another phone): signed out, like the token that went with it", async () => {
    serve(() => json(meA));
    await persistSignIn(S, "token-A");
    for (const k of Object.keys(vault)) delete vault[k];
    __resetVaultForTests();
    expect(await restoreAccount()).toBeNull();
    // Signing in again works, with a new key.
    await persistSignIn(S, "token-A");
    __resetVaultForTests();
    expect(await restoreAccount()).toMatchObject({ scope: SA, hasToken: true });
  });
});

describe("elapsed_ms: how long ago, by the phone's uptime clock", () => {
  const made = { mono_ms: 1_000_000, boot_id: "boot-7" };
  it("same boot: the difference between the two readings", () => {
    expect(elapsedMs(made, { ms: 1_000_000 + 5 * 3600_000, boot: "boot-7" })).toBe(5 * 3600_000);
    expect(elapsedMs(made, { ms: 1_000_000, boot: "boot-7" })).toBe(0);
  });
  it("after a reboot: unknown, nothing is sent", () => {
    expect(elapsedMs(made, { ms: 42_000, boot: "boot-8" })).toBeUndefined();
    // The same boot id with a clock that went back cannot be the same boot.
    expect(elapsedMs(made, { ms: 999_000, boot: "boot-7" })).toBeUndefined();
  });
  it("no uptime clock (web, Expo Go, an older build), or a punch made without one: unknown", () => {
    expect(elapsedMs(made, null)).toBeUndefined();
    expect(elapsedMs({}, { ms: 5, boot: "boot-7" })).toBeUndefined();
    expect(elapsedMs({ mono_ms: 5 }, { ms: 50, boot: "boot-7" })).toBeUndefined();
    expect(elapsedMs(made)).toBeUndefined(); // the module is missing under jest: degrades to "unknown"
  });
  it("is recomputed at every send attempt, and left out of the body when unknown", async () => {
    await signedInAsA();
    serve(() => json({ id: "p1", direction: "in" }));
    const send = punchSender(clientA());
    mockUptime.now = { ms: 1_060_000, boot: "boot-7" };
    await send(item(made), { queued: true });
    mockUptime.now = { ms: 1_600_000, boot: "boot-7" };
    await send(item(made), { queued: true });
    mockUptime.now = { ms: 3_000, boot: "boot-8" }; // the phone restarted
    await send(item(made), { queued: true });
    mockUptime.now = null;
    await send(item(made), { queued: true });
    expect(calls.map((c) => c.body!.elapsed_ms)).toEqual([60_000, 600_000, undefined, undefined]);
    expect("elapsed_ms" in calls[2].body!).toBe(false);
    // The claim itself never changes.
    expect(new Set(calls.map((c) => c.body!.occurred_at)).size).toBe(1);
  });
});

describe("S4: online means the company's server answers", () => {
  const O = S.url;
  it("follows the result of the requests, not the phone's idea of the internet", async () => {
    setServer(O, null);
    expect(net.online).toBe(true); // nothing tried yet: assume yes, and try
    await signedInAsA();
    serve(() => Promise.reject(new TypeError("Network request failed")));
    await clientA().me().catch(() => undefined);
    expect(net.online).toBe(false);
    serve(() => json(meA));
    await clientA().me();
    expect(net.online).toBe(true);
    // An answer that is not the API's (a captive portal's page) is not the server.
    serve(() => new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } }));
    await clientA().me().catch(() => undefined);
    expect(net.online).toBe(false);
    // The server answering "no" is still the server answering.
    serve(() => json({ error: { code: "forbidden", message: "" } }, 403));
    await clientA().me().catch(() => undefined);
    expect(net.online).toBe(true);
  });

  it("ignores answers about another server", () => {
    setServer(O, null);
    noteReach("https://autre.example.tn", false);
    expect(net.online).toBe(true);
  });

  it("airplane mode is offline at once; any network coming back means 'try again'", () => {
    setServer(O, null);
    let kicks = 0;
    const off = onNetChange(() => kicks++);
    __setLinkForTests(false);
    expect(net.online).toBe(false);
    __setLinkForTests(true);
    expect(net.online).toBe(true);
    expect(kicks).toBe(2);
    // The server was unreachable; the Wi-Fi changes: forget that and try again.
    noteReach(O, false);
    expect(net.online).toBe(false);
    __setLinkForTests(false);
    __setLinkForTests(true);
    expect(net.online).toBe(true);
    off();
  });

  it("while the server is unreachable, asks again by itself until it answers", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    let up = false;
    let asked = 0;
    setServer(O, async () => (asked++, up));
    noteReach(O, false);
    expect(net.online).toBe(false);
    await jest.advanceTimersByTimeAsync(PROBE_FIRST_MS + 100);
    expect(asked).toBe(1);
    expect(net.online).toBe(false);
    up = true;
    await jest.advanceTimersByTimeAsync(PROBE_FIRST_MS * 2 + 100);
    expect(asked).toBe(2);
    expect(net.online).toBe(true);
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(asked).toBe(2); // online: no more probing
    jest.useRealTimers();
  });

  it("the demo's simulated outage is offline, and its end is 'try again'", () => {
    setServer("https://demo.waqti.local", null);
    simulateOffline(true);
    expect(net.online).toBe(false);
    simulateOffline(false);
    expect(net.online).toBe(true);
  });
});

describe("requests", () => {
  it("sends a queued punch with the contract's fields only", async () => {
    await signedInAsA();
    serve(() => json({ id: "p1" }));
    await punchSender(clientA())({
      client_id: "contract-0001", scope: SA, direction: "out", occurred_at: "2026-12-21T16:00:00.000Z", device_at: "2026-12-21T15:00:00.000Z", clock_offset_ms: 3_600_000,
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
    await signedInAsA();
    serve(() => new Promise<Response>(() => undefined));
    const p = clientA().me().catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    const err = await p;
    expect(err).not.toBeInstanceOf(ApiError);
    expect(classify(err)).toBe("retry");
    jest.useRealTimers();
  });

  it("S6: reports a token refused by Waqti itself, and a token that works again", async () => {
    await signedInAsA();
    const seen: boolean[] = [];
    serve((n) => (n === 1 ? json({ error: { code: "unauthorized", message: "expired" } }, 401) : json({ user_id: "u" })));
    const api = clientA((ok) => seen.push(ok));
    const err = await api.me().catch((e: unknown) => e);
    expect(classify(err)).toBe("needs_login");
    await api.me();
    expect(seen).toEqual([false, true]);
  });

  it("S6: a 401 written by something on the way is not a refused session", async () => {
    await signedInAsA();
    const seen: boolean[] = [];
    serve(() => new Response("<html>401 Authorization Required</html>", { status: 401, headers: { "content-type": "text/html" } }));
    const err = await clientA((ok) => seen.push(ok)).me().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(classify(err)).toBe("stuck");
    expect(seen).toEqual([]);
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
    await signedInAsA();
    await setClockOrigin(S.url);
    serve(() => json({ user_id: "u" }, 200, { date: new Date(Date.now() + 2 * 3_600_000).toUTCString() }));
    await clientA().me();
    expect(Math.abs(clockOffset() - 2 * 3_600_000)).toBeLessThan(2_000);
  });
});
