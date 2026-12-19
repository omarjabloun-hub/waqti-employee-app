/* Who is signed in, to which server, and the API client for it. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createClient, type Me, type WaqtiClient } from "../../vendor/api-client/index.ts";
import { demoFetch, resetDemo } from "../api/demo";
import { secure } from "../auth/secure";
import { betterAuthJwt, betterAuthSignOut, type Provider } from "../auth/server";
import { clearOutbox } from "../offline/outbox";
import { clearCache } from "./resource";

export type Session = { mode: "demo" } | { mode: "server"; url: string; host: string; provider: Provider };

const SESSION_KEY = "waqti.session";
const TOKEN_KEY = "waqti.token";

type Ctx = {
  ready: boolean;
  session: Session | null;
  api: WaqtiClient | null;
  me: Me | null;
  startDemo: () => Promise<void>;
  signedIn: (s: Session, token: string | null) => Promise<Me>;
  signOut: () => Promise<void>;
  setMe: (m: Me) => void;
};
const SessionCtx = createContext<Ctx | null>(null);

function makeClient(s: Session, onUnauthorized: () => void): WaqtiClient {
  if (s.mode === "demo") return createClient({ baseUrl: "https://demo.waqti.local", getToken: () => "demo", fetch: demoFetch });
  let jwt: { jwt: string; exp: number } | null = null;
  const getToken = async () => {
    const stored = await secure.get(TOKEN_KEY);
    if (!stored) return null;
    if (s.provider === "dev") return stored;
    if (!jwt || jwt.exp - Date.now() < 60_000) {
      jwt = await betterAuthJwt(s.url, stored);
      if (!jwt) {
        onUnauthorized();
        return null;
      }
    }
    return jwt.jwt;
  };
  const wrapped: typeof fetch = async (input, init) => {
    const r = await fetch(input, init);
    if (r.status === 401) {
      jwt = null;
      onUnauthorized();
    }
    return r;
  };
  return createClient({ baseUrl: s.url, getToken, fetch: wrapped });
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    (async () => {
      const raw = await AsyncStorage.getItem(SESSION_KEY);
      const meRaw = await AsyncStorage.getItem(`${SESSION_KEY}.me`);
      if (raw) {
        setSession(JSON.parse(raw) as Session);
        if (meRaw) setMe(JSON.parse(meRaw) as Me);
      }
      setReady(true);
    })();
  }, []);

  const signOut = useCallback(async () => {
    const tok = await secure.get(TOKEN_KEY);
    if (session?.mode === "server" && session.provider === "better-auth" && tok) await betterAuthSignOut(session.url, tok);
    if (session?.mode === "demo") await resetDemo();
    await secure.del(TOKEN_KEY);
    await AsyncStorage.multiRemove([SESSION_KEY, `${SESSION_KEY}.me`]);
    await clearOutbox();
    clearCache();
    setMe(null);
    setSession(null);
  }, [session]);

  useEffect(() => {
    if (expired) {
      setExpired(false);
      void signOut();
    }
  }, [expired, signOut]);

  const api = useMemo(() => (session ? makeClient(session, () => setExpired(true)) : null), [session]);

  const signedIn = useCallback(async (s: Session, token: string | null) => {
    if (token) await secure.set(TOKEN_KEY, token);
    const client = makeClient(s, () => undefined);
    const m = await client.me();
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(s));
    await AsyncStorage.setItem(`${SESSION_KEY}.me`, JSON.stringify(m));
    clearCache();
    setMe(m);
    setSession(s);
    return m;
  }, []);

  const startDemo = useCallback(async () => {
    await signedIn({ mode: "demo" }, null);
  }, [signedIn]);

  return (
    <SessionCtx.Provider value={{ ready, session, api, me, startDemo, signedIn, signOut, setMe }}>{children}</SessionCtx.Provider>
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
