/* Tiny data layer: load, cache in memory and on the phone, show the cached
   copy when offline, reload on demand or when something invalidates it. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

type Entry = { data: unknown; at: number };
const mem = new Map<string, Entry>();
const subs = new Map<string, Set<() => void>>();
const PREFIX = "waqti.cache.";

export function clearCache() {
  mem.clear();
  void AsyncStorage.getAllKeys().then((ks) => AsyncStorage.multiRemove(ks.filter((k) => k.startsWith(PREFIX))));
}

/** Reloads every resource whose key starts with one of the prefixes. */
export function invalidate(...prefixes: string[]) {
  for (const [k, set] of subs) if (prefixes.some((p) => k.startsWith(p))) set.forEach((f) => f());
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
      void AsyncStorage.setItem(PREFIX + k, JSON.stringify({ data, at }));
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
      void AsyncStorage.getItem(PREFIX + key).then((raw) => {
        if (!raw || !alive || mem.has(key)) return;
        const c = JSON.parse(raw) as Entry;
        setState((s) => (s.data === undefined ? { ...s, data: c.data as T, at: c.at } : s));
      });
    void reload();
    const set = subs.get(key) ?? new Set();
    const f = () => void reload();
    set.add(f);
    subs.set(key, set);
    return () => {
      alive = false;
      set.delete(f);
    };
  }, [key, reload]);

  return { data: state.data, error: state.error, loading: state.loading, updatedAt: state.at, reload };
}
