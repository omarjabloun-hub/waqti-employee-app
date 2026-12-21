import { ApiError } from "../../vendor/api-client/index.ts";
import type { Key } from "../i18n/strings";

const KNOWN: Record<string, Key> = {
  outside_geofence: "err_outside_geofence",
  position_required: "err_position_required",
  self_service_disabled: "err_self_service_disabled",
  not_clocked_in: "err_not_clocked_in",
  not_on_break: "err_not_on_break",
  already_clocked_in: "err_already_clocked_in",
  already_on_break: "err_already_on_break",
  forbidden: "err_forbidden",
  insufficient_balance: "insufficient_balance",
  invalid_dates: "invalid_dates",
};

/** A plain sentence for an API error (never the raw server message). */
export function errorText(e: unknown, t: (k: Key) => string): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return t("err_session");
    const k = KNOWN[e.code];
    if (k) {
      const d = e.details as { distance_m?: number; radius_m?: number } | undefined;
      if (e.code === "outside_geofence" && d?.distance_m != null) return `${t(k)} (${d.distance_m} m / ${d.radius_m} m)`;
      return t(k);
    }
    return t("err_generic");
  }
  return t("server_unreachable");
}
