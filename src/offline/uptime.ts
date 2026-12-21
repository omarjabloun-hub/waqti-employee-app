/* How long ago a punch was made, measured on a clock the user cannot set.

   Each punch keeps the phone's uptime (sleep included) and the boot it was
   read in. When the punch is sent, the difference with the uptime at that
   moment is `elapsed_ms`: the server then places the punch at "its own clock
   minus elapsed", whatever the phone's wall clock says. After a reboot the
   uptime clock restarts, so nothing is sent and the server falls back to the
   phone's wall clock (`occurred_at` corrected with `sent_at`). */
import { uptimeNow, type Uptime } from "../../modules/waqti-clock";

export { uptimeNow, type Uptime };

/** A week: beyond the server's 72 h limit anyway, and well below any overflow. */
const MAX_ELAPSED_MS = 7 * 24 * 3600_000;

/** Milliseconds between a punch and now, or undefined when it cannot be known (no uptime clock, another boot). */
export function elapsedMs(punch: { mono_ms?: number; boot_id?: string }, now: Uptime | null = uptimeNow()): number | undefined {
  if (!now || typeof punch.mono_ms !== "number" || !punch.boot_id) return undefined;
  if (punch.boot_id !== now.boot) return undefined;
  const d = now.ms - punch.mono_ms;
  // The uptime clock never goes back within one boot: if it did, the boot id lied.
  if (!Number.isFinite(d) || d < 0 || d > MAX_ELAPSED_MS) return undefined;
  return Math.round(d);
}
