/* Local Expo module: a monotonic clock that keeps counting while the phone
   sleeps and that the user cannot set, plus an identifier of the current boot.

   Android: SystemClock.elapsedRealtime() and Settings.Global.BOOT_COUNT.
   iOS: mach_continuous_time() and kern.bootsessionuuid.

   Absent on the web, under jest, in Expo Go and in builds made before this
   module existed: `uptimeNow()` then returns null and callers send no elapsed
   time (the server falls back to the phone's wall clock). */
import { requireOptionalNativeModule } from "expo";

export type Uptime = {
  /** Milliseconds since the phone booted, sleep included. */
  ms: number;
  /** Changes at every boot: two readings compare only when it is the same. */
  boot: string;
};

type Native = { now(): { uptimeMs?: unknown; bootId?: unknown } };

let native: Native | null | undefined;

export function uptimeNow(): Uptime | null {
  try {
    if (native === undefined) native = requireOptionalNativeModule<Native>("WaqtiClock");
    const r = native?.now();
    if (!r || typeof r.uptimeMs !== "number" || !Number.isFinite(r.uptimeMs) || r.uptimeMs < 0) return null;
    if (typeof r.bootId !== "string" || !r.bootId) return null;
    return { ms: Math.round(r.uptimeMs), boot: r.bootId };
  } catch {
    return null;
  }
}
