/* Position at clock-in only (when-in-use permission, never in the background). */
import * as Location from "expo-location";

export type Fix = { latitude: number; longitude: number; accuracy_m?: number; mocked?: boolean };
export type GeoResult = { status: "ok"; fix: Fix } | { status: "denied" } | { status: "unavailable" };

export async function locateForPunch(): Promise<GeoResult> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== "granted" && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return { status: "denied" };
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 10_000)),
    ]);
    const p = pos ?? (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }));
    if (!p) return { status: "unavailable" };
    return {
      status: "ok",
      fix: {
        latitude: p.coords.latitude,
        longitude: p.coords.longitude,
        accuracy_m: p.coords.accuracy != null ? Math.round(p.coords.accuracy) : undefined,
        mocked: p.mocked,
      },
    };
  } catch {
    return { status: "unavailable" };
  }
}
