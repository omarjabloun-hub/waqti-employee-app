/* Small rules for the phone's storage (AsyncStorage), shared by the outbox and
   the read cache.

   - A write that never answers is given up after a few seconds and reported
     as failed, so nothing waits on it forever.
   - The read cache (copies of screens' data) is the only thing here that can
     be thrown away. It is trimmed at start, and emptied when a punch could not
     be written: punches come first. */
import AsyncStorage from "@react-native-async-storage/async-storage";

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

/** Deletes cached copies that are old, unreadable, or beyond the newest CACHE_MAX_ENTRIES. */
export async function trimCache(now = Date.now()): Promise<number> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
    if (!keys.length) return 0;
    const pairs = await AsyncStorage.multiGet(keys);
    const kept: { k: string; at: number }[] = [];
    const drop: string[] = [];
    for (const [k, raw] of pairs) {
      let at = NaN;
      try {
        at = Number((JSON.parse(raw ?? "null") as { at?: unknown } | null)?.at);
      } catch {
        /* unreadable: dropped */
      }
      if (!Number.isFinite(at) || now - at > CACHE_MAX_AGE_MS) drop.push(k);
      else kept.push({ k, at });
    }
    kept.sort((a, b) => b.at - a.at);
    for (const x of kept.slice(CACHE_MAX_ENTRIES)) drop.push(x.k);
    if (drop.length) await AsyncStorage.multiRemove(drop);
    return drop.length;
  } catch {
    return 0;
  }
}
