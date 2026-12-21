/* The API client of one sign-in, and what keeps a request with its account.

   Three things make sure a punch of account A can never leave with the
   token of account B:

   1. The scope. Every account has a stable name on this phone:
      server origin + company id + user id (`scopeOf`). Queued punches and
      cached data carry it.
   2. The token is stored with its owner. Secure storage holds ONE record,
      { token, scope }, written in one go once the server has said whose
      token it is (GET /v1/me). A client made for a scope only ever uses a
      record that names that same scope: after a crash in the middle of a
      change of account, the session on disk and the token on disk may
      disagree, and then the token is simply not used (the employee signs in
      again; nothing is sent meanwhile).
   3. The epoch. Every sign-in and sign-out calls `newEpoch()` first, and a
      client refuses to go on with anything it read after that. */
import * as Application from "expo-application";
import { createClient, type Me, type PunchAck, type WaqtiClient } from "../../vendor/api-client/index.ts";
import { demoFetch } from "../api/demo";
import { withTimeout } from "../api/http";
import { secure } from "../auth/secure";
import { betterAuthJwt, type Provider } from "../auth/server";
import { noteReach } from "../offline/net";
import type { Item, Sender } from "../offline/outbox";
import { noteServerTime } from "../offline/serverClock";
import { elapsedMs } from "../offline/uptime";

export type Session = { mode: "demo" } | { mode: "server"; url: string; host: string; provider: Provider; /** Better Auth origin, when not the API's own. */ authUrl?: string };

/** Secure storage: the token and the scope of the account it belongs to, as one record. */
export const AUTH_KEY = "waqti.auth.v2";
/** Where earlier builds kept the bare token, with nothing saying whose it was. Never used again: see `readAuth`. */
export const LEGACY_TOKEN_KEY = "waqti.token";
const DEMO_URL = "https://demo.waqti.local";
export const DEMO_SCOPE = "demo";

/** scheme://host[:port] in lower case, default port dropped: the same server however its address was typed. */
export function serverOrigin(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, "");
  }
}

/** The owner of queued punches, of cached data and of the stored token: one user of one company on one server.
    Stable: it does not change when an administrator links the user to an employee record, nor with the way the
    server's address was typed. */
export function scopeOf(s: Session | null, me: Me | null): string | null {
  if (!s) return null;
  if (s.mode === "demo") return DEMO_SCOPE;
  if (!me?.user_id) return null;
  return `v3|${serverOrigin(s.url)}|${me.tenant?.id ?? "-"}|${me.user_id}`;
}

/** Earlier builds named an account `<server url>|<employee id, or user id>`. Recognises those names for the
    account signed in now, so its queued punches follow it under the new name. Same server (by origin), and the
    employee or the user is the one signed in: nobody else's punches match. */
export function legacyScopeMatcher(s: Session | null, me: Me | null): (scope: string) => boolean {
  if (!s || s.mode !== "server" || !me) return () => false;
  const origin = serverOrigin(s.url);
  const who = new Set([me.employee_id, me.user_id].filter((x): x is string => typeof x === "string" && x.length > 0));
  return (scope) => {
    if (scope.startsWith("v3|")) return false;
    const cut = scope.lastIndexOf("|");
    if (cut <= 0) return false;
    return who.has(scope.slice(cut + 1)) && serverOrigin(scope.slice(0, cut)) === origin;
  };
}

export const originOf = (s: Session) => (s.mode === "demo" ? DEMO_URL : s.url);

// ---------- the stored token ----------

export type AuthRecord = { v: 2; token: string; scope: string };

/** The stored token, only if it belongs to `scope`. Anything else (no record, a record of another account,
    an unreadable one, a bare token of an earlier build) is "no token". */
export async function readAuth(scope: string): Promise<string | null> {
  const raw = await secure.get(AUTH_KEY);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<AuthRecord>;
    return r && r.v === 2 && typeof r.token === "string" && r.token && r.scope === scope ? r.token : null;
  } catch {
    return null;
  }
}

/** Stores the token with its owner, in one write. */
export const writeAuth = (token: string, scope: string) => secure.set(AUTH_KEY, JSON.stringify({ v: 2, token, scope } satisfies AuthRecord));

export async function clearAuth() {
  await secure.del(AUTH_KEY);
  await secure.del(LEGACY_TOKEN_KEY).catch(() => undefined);
}

let epoch = 0;
/** Call before the stored token changes hands: every client made so far stops using it. */
export function newEpoch() {
  epoch++;
}
export class SessionChanged extends Error {}

/** Whether the server itself said 401 (its error envelope), not something on the way. */
async function waqti401(r: Response): Promise<boolean> {
  if (r.status !== 401) return false;
  try {
    const body = (await r.clone().json()) as { error?: { code?: unknown } } | null;
    return typeof body?.error?.code === "string";
  } catch {
    return false;
  }
}

export type ClientOptions = {
  /** The account this client works for. Its requests only ever carry a stored token that names this scope. */
  scope?: string | null;
  /** A token not stored yet (the sign-in in progress, before we know whose it is). */
  token?: string;
  /** The server accepted (true) or, in its own words, refused (false) our credentials. */
  onAuth?: (ok: boolean) => void;
};

export function makeClient(s: Session, opts: ClientOptions = {}): WaqtiClient {
  const mine = epoch;
  const origin = originOf(s);
  const base = withTimeout(s.mode === "demo" ? demoFetch : (input, init) => fetch(input, init));
  // Every answer tells us whether the server can be reached, and a JSON one what time it is there.
  const observed: typeof fetch = async (input, init) => {
    const t0 = Date.now();
    let r: Response;
    try {
      r = await base(input, init);
    } catch (e) {
      if (mine === epoch) noteReach(origin, false);
      throw e;
    }
    const isJson = (r.headers.get("content-type") ?? "").includes("json");
    // An answer that is not JSON did not come from the Waqti API (a proxy's page, a captive portal).
    if (mine === epoch) noteReach(origin, isJson);
    if (r.ok && isJson) noteServerTime(origin, r.headers.get("date"), t0, Date.now());
    return r;
  };
  if (s.mode === "demo") return createClient({ baseUrl: DEMO_URL, getToken: () => "demo", fetch: observed });

  let jwt: { jwt: string; exp: number } | null = null;
  const storedToken = async () => {
    const stored = opts.token ?? (opts.scope ? await readAuth(opts.scope) : null);
    if (mine !== epoch) throw new SessionChanged("the session changed");
    return stored;
  };
  const getToken = async () => {
    const stored = await storedToken();
    if (!stored) return null; // the request goes without a token and comes back 401
    if (s.provider === "dev") return stored;
    if (!jwt || jwt.exp - Date.now() < 60_000) {
      const fresh = await betterAuthJwt(s.authUrl ?? s.url, stored);
      if (mine !== epoch) throw new SessionChanged("the session changed");
      jwt = fresh;
    }
    return jwt?.jwt ?? null;
  };
  const wrapped: typeof fetch = async (input, init) => {
    let r = await observed(input, init);
    if (r.status === 401 && s.provider === "better-auth") {
      // The short-lived JWT may simply have expired: get a new one and ask once more.
      // (A 401 means the request was not processed, so asking again is safe.)
      jwt = null;
      const stored = await storedToken();
      const fresh = stored ? await betterAuthJwt(s.authUrl ?? s.url, stored) : null;
      if (mine !== epoch) throw new SessionChanged("the session changed");
      if (fresh) {
        jwt = fresh;
        r = await observed(input, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), authorization: `Bearer ${fresh.jwt}` } });
      }
    }
    if (mine === epoch && opts.onAuth) {
      if (r.ok) opts.onAuth(true);
      else if (await waqti401(r)) opts.onAuth(false);
    }
    return r;
  };
  return createClient({ baseUrl: s.url, getToken, fetch: wrapped });
}

/** Asks the server whether it is there, without credentials: the probe used while the app is "offline". */
export function serverProbe(s: Session): () => Promise<boolean> {
  if (s.mode === "demo") {
    return async () => {
      try {
        return (await demoFetch(`${DEMO_URL}/healthz`)).ok;
      } catch {
        return false;
      }
    };
  }
  const f = withTimeout((input, init) => fetch(input, init), 8_000);
  return async () => {
    try {
      const r = await f(`${s.url}/healthz`);
      return r.ok && (r.headers.get("content-type") ?? "").includes("json");
    } catch {
      return false;
    }
  };
}

const appVersion = Application.nativeApplicationVersion ?? "web";

/** Sends one queued punch with the client of the account it belongs to. */
export function punchSender(api: WaqtiClient): Sender {
  return (q: Item, ctx: { queued: boolean }) =>
    (api.clock as (b: Record<string, unknown>) => Promise<PunchAck>)({
      // Identical at every attempt: the server answers a retry from these three.
      direction: q.direction,
      client_id: q.client_id,
      occurred_at: q.occurred_at,
      // Per attempt: was it the live tap or a later send, the phone's clock right now, and how long ago the
      // punch was made by the phone's uptime clock (left out when unknown: another boot, no such clock).
      queued: ctx.queued,
      sent_at: new Date().toISOString(),
      elapsed_ms: elapsedMs(q),
      latitude: q.latitude,
      longitude: q.longitude,
      accuracy_m: q.accuracy_m,
      mocked: q.mocked,
      app_version: (q.app_version ?? appVersion).slice(0, 32),
    });
}
