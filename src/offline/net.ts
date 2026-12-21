/* Network status shared by the API layer, the outbox and the UI.

   This is a hint, not a gate: the phone can say "offline" behind a firewall
   that blocks its reachability probe, so the outbox keeps trying on its own
   timer whatever this says. It decides what the UI shows (banner, disabled
   forms) and gives the outbox an immediate "network is back" trigger. */
import NetInfo from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";

type L = () => void;
const listeners = new Set<L>();
export const net = { online: true };

let real = true;
let simulated = false;

function apply() {
  const online = real && !simulated;
  if (online !== net.online) {
    net.online = online;
    listeners.forEach((l) => l());
  }
}

NetInfo.addEventListener((s) => {
  real = s.isConnected !== false && s.isInternetReachable !== false;
  apply();
});

export function onNetChange(l: L) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useOnline() {
  return useSyncExternalStore(onNetChange, () => net.online, () => true);
}

/** Demo only: behave as if the phone had no network (the demo API then fails like a real network). */
export function simulateOffline(on: boolean) {
  simulated = on;
  apply();
  simListeners.forEach((l) => l());
}
const simListeners = new Set<L>();
export function useSimulatedOffline() {
  return useSyncExternalStore(
    (l) => {
      simListeners.add(l);
      return () => simListeners.delete(l);
    },
    () => simulated,
    () => false,
  );
}
