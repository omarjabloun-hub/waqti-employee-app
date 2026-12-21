/* Small rules for the phone's storage (AsyncStorage), shared by the outbox and
   the read cache.

   - A write that never answers is given up after a few seconds and reported
     as failed, so nothing waits on it forever.
   - The read cache (copies of screens' data) is the only thing here that can
     be thrown away. It is trimmed at start, and emptied when a punch could not
     be written: punches come first.
   - A cached copy is stored as { at, box }: `box` is { data, at } sealed with
     the key of this install (offline/vault.ts), `at` is repeated outside so
     that trimming does not have to open every copy. A copy that does not open
     is deleted; without a key nothing is cached. Copies written in clear by an
     earlier build are sealed at the first start (or deleted if there is no
     key). The web build stores { data, at } as before. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { VaultOpenError, isSealed, open, seal, vaultEnabled } from "./vault";

export const CACHE_PREFIX = "waqti.cache.";
export const WRITE_TIMEOUT_MS = 8_000;
/** Cached copies older than this are deleted at start. */
export const CACHE_MAX_AGE_MS = 45 * 24 * 3600_000;
/** At most this many cached copies are kept (the newest). */
export const CACHE_MAX_ENTRIES = 80;

export class StorageTimeout extends Error {}

/** `p`, or a StorageTimeout after `ms`. `late` is called if `p` ends after we gave up on it. */
export function timed<T>(p: Promise<T>, ms = WRITE_TIMEOUT_MS, late?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let gaveUp = false;
    const timer = setTimeout(() => {
      gaveUp = true;
      reject(new StorageTimeout("storage did not answer"));
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        if (gaveUp) late?.();
        else resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        if (gaveUp) late?.();
        else reject(e);
      },
    );
  });
}

export type Cached = { data: unknown; at: number };

/** Stores a cached copy under `name`, sealed. Never throws; without a key nothing is stored in clear. */
export async function writeCached(name: string, entry: Cached): Promise<boolean> {
  try {
    const text = JSON.stringify(entry);
    const body = vaultEnabled() ? JSON.stringify({ at: entry.at, box: await seal(name, text) }) : text;
    await AsyncStorage.setItem(name, body);
    return true;
  } catch {
    // What may be there is older than what the screen now shows, and perhaps in clear.
    if (vaultEnabled()) await AsyncStorage.removeItem(name).catch(() => undefined);
    return false;
  }
}

/** The cached copy stored under `name`, or null. A copy that does not open (lost key, damaged, moved) is deleted;
    one written in clear by an earlier build is given back as it is. */
export async function readCached(name: string): Promise<Cached | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(name);
  } catch {
    return null;
  }
  if (raw == null) return null;
  const discard = () => void AsyncStorage.removeItem(name).catch(() => undefined);
  let c: { data?: unknown; at?: unknown; box?: unknown } | null;
  try {
    c = JSON.parse(raw) as typeof c;
  } catch {
    c = null;
  }
  if (!c || typeof c !== "object") return discard(), null;
  if (typeof c.box === "string" && isSealed(c.box)) {
    try {
      const e = JSON.parse(await open(name, c.box)) as Cached;
      if (e && typeof e === "object" && Number.isFinite(e.at)) return { data: e.data, at: e.at };
      return discard(), null;
    } catch (e) {
      // No key right now: the copy may open later. Anything else: it never will.
      if (e instanceof VaultOpenError || e instanceof SyntaxError) discard();
      return null;
    }
  }
  if (!("data" in c) || typeof c.at !== "number" || !Number.isFinite(c.at)) return discard(), null;
  // Written in clear by an earlier build (or by the web build): `trimCache` seals those at start.
  return { data: c.data, at: c.at };
}

/** Deletes every cached copy. Used when the phone could not store a punch. Never touches punches. */
export async function dropCache(): Promise<number> {
  try {
    const keys = (await timed(AsyncStorage.getAllKeys())).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length) await timed(AsyncStorage.multiRemove(keys));
    return keys.length;
  } catch {
    return 0;
  }
}

/** Deletes cached copies that are old, unreadable, or beyond the newest CACHE_MAX_ENTRIES.
    Copies an earlier build wrote in clear are sealed here, once (deleted when there is no key to seal them). */
export async function trimCache(now = Date.now()): Promise<number> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
    if (!keys.length) return 0;
    const pairs = await AsyncStorage.multiGet(keys);
    const kept: { k: string; at: number; raw: string | null; clear?: Cached }[] = [];
    const drop: string[] = [];
    for (const [k, raw] of pairs) {
      let at = NaN;
      let clear: Cached | undefined;
      try {
        const c = JSON.parse(raw ?? "null") as { at?: unknown; data?: unknown; box?: unknown } | null;
        at = typeof c?.at === "number" ? c.at : NaN;
        if (vaultEnabled() && c && typeof c.box !== "string") clear = { data: c.data, at };
      } catch {
        /* unreadable: dropped */
      }
      if (!Number.isFinite(at) || now - at > CACHE_MAX_AGE_MS) drop.push(k);
      else kept.push({ k, at, raw, clear });
    }
    kept.sort((a, b) => b.at - a.at);
    for (const x of kept.slice(CACHE_MAX_ENTRIES)) drop.push(x.k);
    if (drop.length) await AsyncStorage.multiRemove(drop);
    let n = drop.length;
    // One at a time: each write gives the screen its turn. `writeCached` deletes the copy it could not seal.
    for (const x of kept.slice(0, CACHE_MAX_ENTRIES)) {
      // Not if a screen has stored a newer copy meanwhile.
      if (!x.clear || (await AsyncStorage.getItem(x.k)) !== x.raw) continue;
      if (!(await writeCached(x.k, x.clear))) n++;
    }
    return n;
  } catch {
    return 0;
  }
}
