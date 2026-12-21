/* The API client of one sign-in, and what keeps a request with its account.

   The token lives under one key in the phone's secure storage. Every sign-in
   and sign-out calls `newEpoch()` before touching it, and a client refuses to
   use a token read after that: a request prepared for account A can never
   leave with the token of account B. */
import * as Application from "expo-application";
import { createClient, type Me, type Punch, type WaqtiClient } from "../../vendor/api-client/index.ts";
import { demoFetch } from "../api/demo";
import { withTimeout } from "../api/http";
import { secure } from "../auth/secure";
import { betterAuthJwt, type Provider } from "../auth/server";
import type { Item, Sender } from "../offline/outbox";
import { noteServerTime } from "../offline/serverClock";

export type Session = { mode: "demo" } | { mode: "server"; url: string; host: string; provider: Provider };

export const TOKEN_KEY = "waqti.token";
const DEMO_URL = "https://demo.waqti.local";
export const DEMO_SCOPE = "demo";

/** The owner of queued punches and cached data: one employee on one server. */
export function scopeOf(s: Session | null, me: Me | null): string | null {
  if (!s) return null;
  if (s.mode === "demo") return DEMO_SCOPE;
  const who = me?.employee_id ?? me?.user_id;
  return who ? `${s.url}|${who}` : null;
}

export const originOf = (s: Session) => (s.mode === "demo" ? DEMO_URL : s.url);

let epoch = 0;
/** Call before the stored token changes hands: every client made so far stops using it. */
export function newEpoch() {
  epoch++;
}
export class SessionChanged extends Error {}

export function makeClient(s: Session, onAuth: (ok: boolean) => void): WaqtiClient {
  const mine = epoch;
  const origin = originOf(s);
  const base = withTimeout(s.mode === "demo" ? demoFetch : (input, init) => fetch(input, init));
  // Every JSON answer tells us the server's time and that the server was reachable.
  const observed: typeof fetch = async (input, init) => {
    const t0 = Date.now();
    const r = await base(input, init);
    if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) noteServerTime(origin, r.headers.get("date"), t0, Date.now());
    return r;
  };
  if (s.mode === "demo") return createClient({ baseUrl: DEMO_URL, getToken: () => "demo", fetch: observed });

  let jwt: { jwt: string; exp: number } | null = null;
  const storedToken = async () => {
    const stored = await secure.get(TOKEN_KEY);
    if (mine !== epoch) throw new SessionChanged("the session changed");
    return stored;
  };
  const getToken = async () => {
    const stored = await storedToken();
    if (!stored) return null;
    if (s.provider === "dev") return stored;
    if (!jwt || jwt.exp - Date.now() < 60_000) {
      const fresh = await betterAuthJwt(s.url, stored);
      if (mine !== epoch) throw new SessionChanged("the session changed");
      jwt = fresh;
    }
    return jwt?.jwt ?? null; // null: the request goes without a token and comes back 401
  };
  const wrapped: typeof fetch = async (input, init) => {
    let r = await observed(input, init);
    if (r.status === 401 && s.provider === "better-auth") {
      // The short-lived JWT may simply have expired: get a new one and ask once more.
      // (A 401 means the request was not processed, so asking again is safe.)
      jwt = null;
      const stored = await storedToken();
      const fresh = stored ? await betterAuthJwt(s.url, stored) : null;
      if (mine !== epoch) throw new SessionChanged("the session changed");
      if (fresh) {
        jwt = fresh;
        r = await observed(input, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), authorization: `Bearer ${fresh.jwt}` } });
      }
    }
    if (mine === epoch && (r.status === 401 || r.ok)) onAuth(r.ok);
    return r;
  };
  return createClient({ baseUrl: s.url, getToken, fetch: wrapped });
}

const appVersion = Application.nativeApplicationVersion ?? "web";

/** Sends one queued punch with the client of the account it belongs to. */
export function punchSender(api: WaqtiClient): Sender {
  return (q: Item, ctx: { queued: boolean }) =>
    (api.clock as (b: Record<string, unknown>) => Promise<Punch>)({
      // Identical at every attempt: the server answers a retry from these three.
      direction: q.direction,
      client_id: q.client_id,
      occurred_at: q.occurred_at,
      // Per attempt: was it the live tap or a later send, and the phone's clock right now
      // (the server compares it with its own to correct a wrong phone clock).
      queued: ctx.queued,
      sent_at: new Date().toISOString(),
      latitude: q.latitude,
      longitude: q.longitude,
      accuracy_m: q.accuracy_m,
      mocked: q.mocked,
      app_version: (q.app_version ?? appVersion).slice(0, 32),
    });
}

