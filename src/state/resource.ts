/* Tiny data layer: load, cache in memory and on the phone, show the cached
   copy when offline, reload on demand or when something invalidates it.
   The copies on the phone are sealed with the key of this install, trimmed at
   start and may be dropped at any time: to make room for a punch, or because
   the key they were sealed with is gone (offline/storage.ts). */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { CACHE_PREFIX, readCached, writeCached } from "../offline/storage";

type Entry = { data: unknown; at: number };
const mem = new Map<string, Entry>();
const subs = new Map<string, Set<() => Promise<void>>>();
const PREFIX = CACHE_PREFIX;

// The copies kept on the phone belong to one account: another account never reads them.
let scope = "none";
const stored = (key: string) => `${PREFIX}${scope}::${key}`;

/** Which account the cache belongs to (null when signed out). */
export function setCacheScope(s: string | null) {
  const next = s ?? "none";
  if (next === scope) return;
  scope = next;
  mem.clear();
}

/** Deletes the copies of one account (or of all of them) from the phone. */
export function clearCache(s?: string | null) {
  const prefix = s ? `${PREFIX}${s}::` : PREFIX;
  if (!s || s === scope) mem.clear();
  void AsyncStorage.getAllKeys()
    .then((ks) => AsyncStorage.multiRemove(ks.filter((k) => k.startsWith(prefix))))
    .catch(() => undefined);
}

/** Reloads every resource whose key starts with one of the prefixes. */
export function invalidate(...prefixes: string[]) {
  for (const [k, set] of subs) if (prefixes.some((p) => k.startsWith(p))) set.forEach((f) => void f());
}

/** Reloads everything on screen; done when every answer (or failure) is in. */
export async function reloadAll(): Promise<void> {
  await Promise.all([...subs.values()].flatMap((set) => [...set].map((f) => f())));
}

export type Resource<T> = { data: T | undefined; error: unknown; loading: boolean; updatedAt: number | null; reload: () => Promise<void> };

export function useResource<T>(key: string, fn: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean; at: number | null }>(() => {
    const e = mem.get(key);
    return { data: e?.data as T | undefined, error: null, loading: !e, at: e?.at ?? null };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const keyRef = useRef(key);
  keyRef.current = key;

  const reload = useCallback(async () => {
    const k = keyRef.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fnRef.current();
      const at = Date.now();
      mem.set(k, { data, at });
      void writeCached(stored(k), { data, at });
      if (keyRef.current === k) setState({ data, error: null, loading: false, at });
    } catch (error) {
      if (keyRef.current === k) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const e = mem.get(key);
    setState({ data: e?.data as T | undefined, error: null, loading: true, at: e?.at ?? null });
    if (!e)
      void readCached(stored(key))
        .then((c) => {
          if (!c || !alive || mem.has(key)) return; // an unreadable copy is just no copy
          setState((s) => (s.data === undefined ? { ...s, data: c.data as T, at: c.at } : s));
        })
        .catch(() => undefined);
    void reload();
    const set = subs.get(key) ?? new Set();
    const f = () => reload();
    set.add(f);
    subs.set(key, set);
    return () => {
      alive = false;
      set.delete(f);
    };
  }, [key, reload]);

  return { data: state.data, error: state.error, loading: state.loading, updatedAt: state.at, reload };
}
