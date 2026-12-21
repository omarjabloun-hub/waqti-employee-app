/* The server's clock as seen from this phone, and when we last heard from it.

   Every JSON answer of the API carries a `Date` header. We compare it with the
   phone's clock (at the middle of the round trip) and keep the difference.

   The app does NOT correct punch times with it. A punch is sent with the
   phone's own time (`occurred_at`, the same at every retry) and with the
   phone's clock at the moment of sending (`sent_at`); the server compares
   `sent_at` with its receive time and corrects a wrong phone clock itself.
   The difference measured here only serves to warn the employee that the
   phone's clock is off (a minute or more, measured within the last day), and
   is noted with each queued punch for support. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const KEY = "waqti.clock.v1";
export const SKEW_MIN_MS = 60_000;
export const SKEW_MAX_AGE_MS = 24 * 3600_000;
const MAX_ROUND_TRIP_MS = 10_000;

type Rec = { origin: string; offset_ms: number | null; offset_at: number | null; contact_at: number };

let origin: string | null = null;
let rec: Rec | null = null;
let shown: { offset_ms: number; last_contact: number | null } = { offset_ms: 0, last_contact: null };
let savedAt = 0;
const listeners = new Set<() => void>();

function publish(force = false) {
  const offset_ms = clockOffset();
  const last_contact = rec?.contact_at ?? null;
  // Re-render at most every half minute unless the correction itself changes.
  if (!force && offset_ms === shown.offset_ms && last_contact !== null && shown.last_contact !== null && last_contact - shown.last_contact < 30_000) return;
  shown = { offset_ms, last_contact };
  listeners.forEach((l) => l());
}

/** Which server the measures belong to (null when signed out). Loads the last measure kept on the phone. */
export async function setClockOrigin(o: string | null) {
  origin = o;
  if (rec && rec.origin !== o) rec = null;
  publish(true);
  if (!o || rec) return;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const r = raw ? (JSON.parse(raw) as Rec) : null;
    if (r && r.origin === o && origin === o && !rec && typeof r.contact_at === "number") rec = r;
  } catch {
    /* no measure: the phone's time is used as it is */
  }
  publish(true);
}

/** Called for each answer of the API: `t0`/`t1` are the phone's clock before and after the request. */
export function noteServerTime(o: string, dateHeader: string | null, t0: number, t1: number) {
  if (o !== origin) return;
  const server = dateHeader ? Date.parse(dateHeader) : NaN;
  const usable = Number.isFinite(server) && t1 >= t0 && t1 - t0 <= MAX_ROUND_TRIP_MS;
  // The header is cut to the second: add half a second to centre it.
  const offset = usable ? Math.round(server + 500 - (t0 + t1) / 2) : null;
  const before = clockOffset();
  rec = { origin: o, offset_ms: offset ?? rec?.offset_ms ?? null, offset_at: offset !== null ? t1 : (rec?.offset_at ?? null), contact_at: t1 };
  const changed = clockOffset() !== before;
  if (changed || t1 - savedAt > 60_000 || t1 < savedAt) {
    savedAt = t1;
    void AsyncStorage.setItem(KEY, JSON.stringify(rec)).catch(() => undefined);
  }
  publish(changed);
}

/** How far the phone's clock is from the server's: 0 unless it is obviously off and the measure is fresh. */
export function clockOffset(now = Date.now()): number {
  if (!rec || rec.offset_ms === null || rec.offset_at === null) return 0;
  const age = now - rec.offset_at;
  if (age < -SKEW_MIN_MS || age > SKEW_MAX_AGE_MS) return 0;
  return Math.abs(rec.offset_ms) >= SKEW_MIN_MS ? rec.offset_ms : 0;
}

/** The measured difference server − phone, however small, when the measure is fresh; 0 when unknown.
    For estimating when a punch that is still on the phone happened in the server's terms. */
export function measuredOffset(now = Date.now()): number {
  if (!rec || rec.offset_ms === null || rec.offset_at === null) return 0;
  const age = now - rec.offset_at;
  return age < -SKEW_MIN_MS || age > SKEW_MAX_AGE_MS ? 0 : rec.offset_ms;
}

export function useServerClock() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
    () => shown,
  );
}

export function __resetClockForTests() {
  origin = null;
  rec = null;
  savedAt = 0;
  shown = { offset_ms: 0, last_contact: null };
}
