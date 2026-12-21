/* Who is signed in, to which server, and the API client for it.

   Also owns the two things that keep a punch with its owner:
   - the scope (server + employee) under which punches are queued and sent;
   - the guarantee that an API client made for one sign-in can never read the
     token of a later one (see `epoch`). */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Me, WaqtiClient } from "../../vendor/api-client/index.ts";
import { resetDemo } from "../api/demo";
import { secure } from "../auth/secure";
import { betterAuthSignOut } from "../auth/server";
import { simulateOffline } from "../offline/net";
import { activate, deactivate, onRefused, onSent, purgeScope } from "../offline/outbox";
import { setClockOrigin } from "../offline/serverClock";
import { DEMO_SCOPE, TOKEN_KEY, makeClient, newEpoch, originOf, punchSender, scopeOf, type Session } from "./client";
import { clearCache, invalidate, setCacheScope } from "./resource";

const SESSION_KEY = "waqti.session";
const ME_KEY = `${SESSION_KEY}.me`;

type Ctx = {
  ready: boolean;
  session: Session | null;
  api: WaqtiClient | null;
  me: Me | null;
  /** Scope of the signed-in account (null when signed out). */
  scope: string | null;
  /** The server refused our credentials (401): data and punches are kept, the employee must sign in again. */
  needsLogin: boolean;
  startDemo: () => Promise<void>;
  signedIn: (s: Session, token: string | null) => Promise<Me>;
  signOut: () => Promise<void>;
  setMe: (m: Me) => void;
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
      try {
        const raw = await AsyncStorage.getItem(SESSION_KEY);
        const meRaw = await AsyncStorage.getItem(ME_KEY);
        const s = raw ? (JSON.parse(raw) as Session) : null;
        const m = meRaw ? (JSON.parse(meRaw) as Me) : null;
        const sc = scopeOf(s, m);
        // Without knowing whose session it is we cannot queue a punch safely: sign in again.
        if (s && sc) {
          setCacheScope(sc);
          void setClockOrigin(originOf(s));
          setSession(s);
          setMe(m);
        }
      } catch {
        /* unreadable session: start signed out; queued punches stay for the next sign-in */
      }
      setReady(true);
    })();
  }, []);

  const scope = scopeOf(session, me);
  const api = useMemo(() => (session ? makeClient(session, (ok) => setNeedsLogin(!ok)) : null), [session]);

  // The outbox is open only while an account is signed in, and only for that account's punches.
  useEffect(() => {
    if (!api || !scope) return;
    const close = activate(scope, punchSender(api));
    const offSent = onSent(() => invalidate("week:", "clock:", "profile:"));
    const offRefused = onRefused((q) => {
      if (q.refusal?.code === "self_service_disabled") invalidate("week:");
    });
    return () => {
      offSent();
      offRefused();
      close();
    };
  }, [api, scope]);

  const signOut = useCallback(async () => {
    newEpoch();
    deactivate();
    const tok = await secure.get(TOKEN_KEY);
    if (session?.mode === "server" && session.provider === "better-auth" && tok) await betterAuthSignOut(session.url, tok);
    if (session?.mode === "demo") {
      // The demo's data is thrown away, and its punches with it. A real account's unsent
      // punches are never deleted here: they wait on the phone for that account's next sign-in.
      await resetDemo();
      await purgeScope(DEMO_SCOPE);
      simulateOffline(false);
    }
    await secure.del(TOKEN_KEY);
    await AsyncStorage.multiRemove([SESSION_KEY, ME_KEY]);
    clearCache();
    setCacheScope(null);
    void setClockOrigin(null);
    setNeedsLogin(false);
    setMe(null);
    setSession(null);
  }, [session]);

  const signedIn = useCallback(
    async (s: Session, token: string | null) => {
      const before = scopeOf(session, me);
      const previous = await secure.get(TOKEN_KEY);
      newEpoch();
      deactivate();
      try {
        if (token) await secure.set(TOKEN_KEY, token);
        const client = makeClient(s, () => undefined);
        const m = await client.me();
        const sc = scopeOf(s, m);
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(s));
        await AsyncStorage.setItem(ME_KEY, JSON.stringify(m));
        if (before && before !== sc) clearCache(before);
        setCacheScope(sc);
        void setClockOrigin(originOf(s));
        setNeedsLogin(false);
        setMe(m);
        setSession(s);
        return m;
      } catch (e) {
        // The sign-in did not go through: put the previous account back exactly as it was.
        newEpoch();
        if (token) await (previous != null ? secure.set(TOKEN_KEY, previous) : secure.del(TOKEN_KEY)).catch(() => undefined);
        setSession((cur) => (cur ? { ...cur } : cur));
        throw e;
      }
    },
    [session, me],
  );

  const startDemo = useCallback(async () => {
    await signedIn({ mode: "demo" }, null);
  }, [signedIn]);

  return (
    <SessionCtx.Provider value={{ ready, session, api, me, scope, needsLogin, startDemo, signedIn, signOut, setMe }}>{children}</SessionCtx.Provider>
  );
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
