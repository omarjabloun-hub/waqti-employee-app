/* Server address rules and sign-in adapters.

   - HTTPS only. Plain http is accepted only for private network addresses
     (a test server on the office Wi-Fi), and only in builds that allow it.
   - Sign-in: the server tells us which provider it runs. A dev server
     (AUTH_PROVIDER=dev) mints a token from an email; a production server runs
     Better Auth on the same origin under /api/auth (email + password), and the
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

/** Checks the server is a Waqti core API and finds its sign-in provider. */
export async function probeServer(url: string): Promise<Provider> {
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
  return d.status === 400 ? "dev" : "better-auth";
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
export async function betterAuthSignIn(url: string, email: string, password: string): Promise<string> {
  const origin = new URL(url).origin;
  const r = await withTimeout(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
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
export async function betterAuthJwt(url: string, session: string): Promise<{ jwt: string; exp: number } | null> {
  const origin = new URL(url).origin;
  const r = await withTimeout(`${origin}/api/auth/token`, { headers: { authorization: `Bearer ${session}` } });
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

export async function betterAuthSignOut(url: string, session: string) {
  const origin = new URL(url).origin;
  await withTimeout(`${origin}/api/auth/sign-out`, { method: "POST", headers: { authorization: `Bearer ${session}` } }).catch(() => undefined);
}
