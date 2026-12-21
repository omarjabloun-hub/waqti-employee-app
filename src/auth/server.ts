/* Server address rules and sign-in adapters.

   - HTTPS only. Plain http is accepted only for private network addresses
     (a test server on the office Wi-Fi), and only in builds that allow it.
   - Sign-in: the server tells us which provider it runs. A dev server
     (AUTH_PROVIDER=dev) mints a token from an email; a production server runs
     Better Auth under /api/auth, on the same origin or a sibling host (auth.<domain> for api.<domain>) (email + password), and the
     app exchanges the Better Auth session for the short-lived JWT core-api
     verifies (GET /api/auth/token). */
import Constants from "expo-constants";

export type Provider = "dev" | "better-auth";

const allowLanHttp = Boolean((Constants.expoConfig?.extra as { allowLanHttp?: boolean } | undefined)?.allowLanHttp);

const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local)$/i;

export type UrlCheck = { ok: true; url: string; host: string; insecure: boolean } | { ok: false; reason: "invalid" | "https_only" };

export function normalizeServerUrl(input: string): UrlCheck {
  let s = input.trim();
  if (!s) return { ok: false, reason: "invalid" };
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  const host = u.hostname;
  if (!host || u.username || u.password) return { ok: false, reason: "invalid" };
  if (u.protocol === "http:") {
    if (!(allowLanHttp && PRIVATE_HOST.test(host))) return { ok: false, reason: "https_only" };
  } else if (u.protocol !== "https:") {
    return { ok: false, reason: "invalid" };
  }
  const url = `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  return { ok: true, url, host: u.host, insecure: u.protocol === "http:" };
}

async function withTimeout(input: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Where Better Auth may live for an API at `url`: the same origin first, then
    the usual sibling hosts of an `api.` host (auth.example.tn, app.example.tn). */
/** The Waqti cloud: every phone signs in here unless someone picks another server. */
export const DEFAULT_SERVER = {
  url: (process.env.EXPO_PUBLIC_WAQTI_SERVER ?? "https://api.waqti.tn").replace(/\/$/, ""),
  authUrl: (process.env.EXPO_PUBLIC_WAQTI_AUTH ?? "https://auth.waqti.tn").replace(/\/$/, ""),
};

export function authCandidates(url: string): string[] {
  const u = new URL(url);
  const out = [u.origin];
  const m = /^api\.(.+)$/i.exec(u.hostname);
  if (m) for (const sub of ["auth", "app"]) out.push(`${u.protocol}//${sub}.${m[1]}${u.port ? `:${u.port}` : ""}`);
  return out;
}

/** Finds the Better Auth origin for an API: the first candidate whose /api/auth/ok answers {ok:true}. */
export async function findAuthOrigin(url: string): Promise<string | null> {
  for (const c of authCandidates(url)) {
    try {
      const r = await withTimeout(`${c}/api/auth/ok`);
      if (!r.ok) continue;
      const body = (await r.json().catch(() => null)) as { ok?: boolean } | null;
      if (body?.ok) return c;
    } catch {
      // not there: try the next one
    }
  }
  return null;
}

/** Checks the server is a Waqti core API and finds its sign-in provider and, for Better Auth, where it runs. */
export async function probeServer(url: string): Promise<{ provider: Provider; authUrl?: string }> {
  const h = await withTimeout(`${url}/healthz`);
  if (!h.ok) throw new Error("not_waqti");
  const body = (await h.json().catch(() => null)) as { ok?: boolean } | null;
  if (!body?.ok) throw new Error("not_waqti");
  // A dev server answers 400 to an empty email; anything else is not dev.
  const d = await withTimeout(`${url}/v1/dev/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "" }),
  });
  if (d.status === 400) return { provider: "dev" };
  const authUrl = await findAuthOrigin(url);
  if (!authUrl) throw new Error("no_auth");
  return { provider: "better-auth", authUrl };
}

export async function devSignIn(url: string, email: string): Promise<string> {
  const r = await withTimeout(`${url}/v1/dev/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  if (!r.ok) throw new Error("signin_failed");
  return ((await r.json()) as { token: string }).token;
}

/** Better Auth email + password. Returns the session token (kept in secure storage). */
export async function betterAuthSignIn(authUrl: string, email: string, password: string): Promise<string> {
  const origin = new URL(authUrl).origin;
  const r = await withTimeout(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    // A phone sends no Origin; Better Auth's origin check trusts its own.
    headers: { "content-type": "application/json", origin },
    // Keep the session cookie in the native cookie jar too: a server without
    // Better Auth's bearer plugin only accepts the cookie at /api/auth/token.
    credentials: "include",
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  if (!r.ok) throw new Error("signin_failed");
  const header = r.headers.get("set-auth-token");
  const body = (await r.json().catch(() => ({}))) as { token?: string };
  const token = header ?? body.token;
  if (!token) throw new Error("signin_failed");
  return token;
}

/** Exchanges a Better Auth session for a short-lived API JWT (kept in memory only). */
export async function betterAuthJwt(authUrl: string, session: string): Promise<{ jwt: string; exp: number } | null> {
  const origin = new URL(authUrl).origin;
  const r = await withTimeout(`${origin}/api/auth/token`, {
    headers: { authorization: `Bearer ${session}` },
    credentials: "include",
  });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error("token_failed");
  const { token } = (await r.json()) as { token: string };
  return { jwt: token, exp: jwtExp(token) };
}

export function jwtExp(jwt: string): number {
  try {
    const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(globalThis.atob(part + "=".repeat((4 - (part.length % 4)) % 4))) as { exp?: number };
    return (json.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}

export async function betterAuthSignOut(authUrl: string, session: string) {
  const origin = new URL(authUrl).origin;
  await withTimeout(`${origin}/api/auth/sign-out`, { method: "POST", headers: { authorization: `Bearer ${session}`, origin }, credentials: "include" }).catch(() => undefined);
}
