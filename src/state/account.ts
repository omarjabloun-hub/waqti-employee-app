/* What the phone remembers of the signed-in account, and the order in which
   it is written. No React here, so the crash cases are tested directly.

   On disk:
     AsyncStorage  waqti.session.v2 = { session, me }     one write, sealed
     secure store  waqti.auth.v2    = { token, scope }    one write

   The session is sealed with the key of this install (offline/vault.ts): it
   names the employee, their email and their company. One written in clear by
   an earlier build is read and sealed at the next start. One that does not
   open (the key is gone, and the token with it) is "signed out": queued
   punches stay for the next sign-in.

   Signing in (possibly as another account than the one on disk):
     1. ask the server who the new token belongs to (GET /v1/me), with the
        token in memory only: nothing on disk has changed yet;
     2. write the token WITH its owner's scope;
     3. write the session.
   A crash between 2 and 3 leaves the old session next to a token that names
   another scope. At the next start that token is not used (`readAuth` gives
   it only to its owner): the old account is shown as "sign in again", its
   queued punches stay on the phone and are not sent with anybody else's
   token. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Me } from "../../vendor/api-client/index.ts";
import { secure } from "../auth/secure";
import { isSealed, open, seal, vaultEnabled } from "../offline/vault";
import { AUTH_KEY, LEGACY_TOKEN_KEY, clearAuth, makeClient, readAuth, scopeOf, writeAuth, type Session } from "./client";

export const SESSION_KEY = "waqti.session.v2";
/** Earlier builds: the session and `me` under two keys, and a bare token (see client.ts). */
const OLD_SESSION_KEY = "waqti.session";
const OLD_ME_KEY = "waqti.session.me";

export type Account = {
  session: Session;
  me: Me | null;
  scope: string;
  /** False when the phone holds no token that belongs to this account: it must sign in again before anything is sent. */
  hasToken: boolean;
};

/** The session as it is stored: sealed, or in clear while no key can be had (signing in must still work). */
async function sessionBody(text: string): Promise<string> {
  try {
    return await seal(SESSION_KEY, text);
  } catch {
    return text;
  }
}

function validSession(x: unknown): Session | null {
  if (!x || typeof x !== "object") return null;
  const s = x as { mode?: unknown; url?: unknown; host?: unknown; provider?: unknown };
  if (s.mode === "demo") return { mode: "demo" };
  if (s.mode === "server" && typeof s.url === "string" && typeof s.host === "string" && (s.provider === "dev" || s.provider === "better-auth")) return { mode: "server", url: s.url, host: s.host, provider: s.provider };
  return null;
}

/** The account kept on the phone, or null (signed out, or unreadable: queued punches stay for the next sign-in). */
export async function restoreAccount(): Promise<Account | null> {
  let session: Session | null = null;
  let me: Me | null = null;
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (raw) {
      const text = isSealed(raw) ? await open(SESSION_KEY, raw) : raw;
      const r = JSON.parse(text) as { session?: unknown; me?: Me | null };
      session = validSession(r.session);
      me = r.me ?? null;
      // Written in clear by an earlier build (or while there was no key): seal it now, before anything else writes it.
      if (session && text === raw && vaultEnabled()) {
        const body = await sessionBody(text);
        if (body !== text) await AsyncStorage.setItem(SESSION_KEY, body).catch(() => undefined);
      }
    } else {
      const old = await AsyncStorage.getItem(OLD_SESSION_KEY);
      const oldMe = await AsyncStorage.getItem(OLD_ME_KEY);
      session = old ? validSession(JSON.parse(old)) : null;
      me = oldMe ? (JSON.parse(oldMe) as Me) : null;
    }
  } catch {
    return null;
  }
  const scope = scopeOf(session, me);
  // Without knowing whose session it is we cannot queue a punch safely: sign in again.
  if (!session || !scope) return null;
  if (session.mode === "demo") return { session, me, scope, hasToken: true };
  let hasToken = false;
  try {
    hasToken = (await readAuth(scope)) !== null;
  } catch {
    hasToken = false;
  }
  // A bare token left by an earlier build says nothing about its owner: it is not trusted, the employee signs in
  // once more (their data and queued punches are kept).
  if (!hasToken) await secure.del(LEGACY_TOKEN_KEY).catch(() => undefined);
  return { session, me, scope, hasToken };
}

/** Signs in: learns whose token it is, then stores it with its owner, then the session. Throws if the server
    does not confirm the account; nothing on disk has changed then. */
export async function persistSignIn(s: Session, token: string | null): Promise<{ me: Me; scope: string }> {
  const me = await makeClient(s, { token: token ?? undefined }).me();
  const scope = scopeOf(s, me);
  if (!scope) throw new Error("the server did not say who is signed in");
  if (s.mode === "server" && token) await writeAuth(token, scope);
  else await clearAuth();
  await AsyncStorage.setItem(SESSION_KEY, await sessionBody(JSON.stringify({ session: s, me })));
  await AsyncStorage.multiRemove([OLD_SESSION_KEY, OLD_ME_KEY]).catch(() => undefined);
  await secure.del(LEGACY_TOKEN_KEY).catch(() => undefined);
  return { me, scope };
}

/** The stored token of `scope`, for the sign-out call to the identity provider. */
export const tokenOf = (scope: string) => readAuth(scope).catch(() => null);

/** Signs out on the phone: the session and the token go, queued punches stay. */
export async function forgetAccount() {
  await AsyncStorage.multiRemove([SESSION_KEY, OLD_SESSION_KEY, OLD_ME_KEY]);
  await clearAuth();
}

export { AUTH_KEY };
