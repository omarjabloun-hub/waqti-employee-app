/* Who is signed in, to which server, and the API client for it.

   Also wires together what keeps a punch with its owner (see state/client and
   state/account): the scope under which punches are queued and sent, and a
   client that only ever uses a token stored for that same scope. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import type { Me, WaqtiClient } from "../../vendor/api-client/index.ts";
import { resetDemo } from "../api/demo";
import { betterAuthSignOut } from "../auth/server";
import { net, onNetChange, setServer, simulateOffline } from "../offline/net";
import { activate, authOk, deactivate, onRefused, onSent, purgeScope } from "../offline/outbox";
import { setClockOrigin } from "../offline/serverClock";
import { trimCache } from "../offline/storage";
import { forgetAccount, persistSignIn, restoreAccount, tokenOf } from "./account";
import { DEMO_SCOPE, legacyScopeMatcher, makeClient, newEpoch, originOf, punchSender, scopeOf, serverProbe, type Session } from "./client";
import { clearCache, invalidate, setCacheScope } from "./resource";

type Ctx = {
  ready: boolean;
  session: Session | null;
  api: WaqtiClient | null;
  me: Me | null;
  /** Scope of the signed-in account (null when signed out). */
  scope: string | null;
  /** The server refused our credentials (401), or the phone holds no token for this account: data and punches
      are kept, the employee must sign in again. */
  needsLogin: boolean;
  startDemo: () => Promise<void>;
  signedIn: (s: Session, token: string | null) => Promise<Me>;
  signOut: () => Promise<void>;
};
const SessionCtx = createContext<Ctx | null>(null);

export { scopeOf, type Session } from "./client";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    (async () => {
      const a = await restoreAccount();
      if (a) {
        setCacheScope(a.scope);
        void setClockOrigin(originOf(a.session));
        setNeedsLogin(!a.hasToken);
        setMe(a.me);
        setSession(a.session);
      }
      setReady(true);
      void trimCache();
    })();
  }, []);

  const scope = scopeOf(session, me);
  const api = useMemo(
    () =>
      session
        ? makeClient(session, {
            scope,
            onAuth: (ok) => {
              setNeedsLogin(!ok);
              // The session works (again): punches that were waiting for a sign-in can go.
              if (ok && scope) authOk(scope);
            },
          })
        : null,
    [session, scope],
  );

  // "Online" is about this server: tell the network module which one, and how to ask it.
  useEffect(() => {
    if (!session) {
      setServer(null, null);
      return;
    }
    setServer(originOf(session), serverProbe(session));
  }, [session]);

  // The outbox is open only while an account is signed in, and only for that account's punches.
  useEffect(() => {
    if (!api || !scope || !session) return;
    const close = activate(scope, punchSender(api), { alias: legacyScopeMatcher(session, me), claimLegacy: session.mode === "server" });
    const offSent = onSent(() => invalidate("week:", "clock:", "profile:", "fixes"));
    // A refusal means the screen was showing something the server does not agree with: load it again.
    const offRefused = onRefused(() => invalidate("week:", "clock:"));
    return () => {
      offSent();
      offRefused();
      close();
    };
    // `me` only matters through `scope` here.
  }, [api, scope, session]);

  // Back in front, or the server is reachable again: what the screens show may be old.
  useEffect(() => {
    if (!session) return;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") invalidate("week:", "clock:");
    });
    let was = net.online;
    const off = onNetChange(() => {
      if (net.online && !was) invalidate("");
      was = net.online;
    });
    return () => {
      sub.remove();
      off();
    };
  }, [session]);

  const signOut = useCallback(async () => {
    newEpoch();
    deactivate();
    if (session?.mode === "server" && session.provider === "better-auth" && scope) {
      const tok = await tokenOf(scope);
      if (tok) await betterAuthSignOut(session.authUrl ?? session.url, tok);
    }
    if (session?.mode === "demo") {
      // The demo's data is thrown away, and its punches with it. A real account's unsent
      // punches are never deleted here: they wait on the phone for that account's next sign-in.
      await resetDemo();
      await purgeScope(DEMO_SCOPE);
      simulateOffline(false);
    }
    await forgetAccount();
    clearCache();
    setCacheScope(null);
    void setClockOrigin(null);
    setNeedsLogin(false);
    setMe(null);
    setSession(null);
  }, [session, scope]);

  const signedIn = useCallback(
    async (s: Session, token: string | null) => {
      const before = scopeOf(session, me);
      newEpoch();
      deactivate();
      try {
        const { me: m, scope: sc } = await persistSignIn(s, token);
        if (before && before !== sc) clearCache(before);
        setCacheScope(sc);
        void setClockOrigin(originOf(s));
        setNeedsLogin(false);
        setMe(m);
        setSession(s);
        return m;
      } catch (e) {
        // The sign-in did not go through: the previous account goes on (a new client is made for it, since
        // the one before was retired by newEpoch).
        newEpoch();
        setSession((cur) => (cur ? { ...cur } : cur));
        throw e;
      }
    },
    [session, me],
  );

  const startDemo = useCallback(async () => {
    await signedIn({ mode: "demo" }, null);
  }, [signedIn]);

  return <SessionCtx.Provider value={{ ready, session, api, me, scope, needsLogin, startDemo, signedIn, signOut }}>{children}</SessionCtx.Provider>;
}

export function useSession(): Ctx {
  const c = useContext(SessionCtx);
  if (!c) throw new Error("SessionProvider missing");
  return c;
}

/** The API client of a signed-in session. Only used under the tabs. */
export function useApi(): WaqtiClient {
  const { api } = useSession();
  if (!api) throw new Error("not signed in");
  return api;
}
