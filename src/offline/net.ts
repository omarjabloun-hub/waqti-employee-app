/* Network status shared by the API layer, the outbox and the UI. */
import NetInfo from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";

type L = () => void;
const listeners = new Set<L>();
export const net = { online: true };

NetInfo.addEventListener((s) => {
  const online = s.isConnected !== false && s.isInternetReachable !== false;
  if (online !== net.online) {
    net.online = online;
    listeners.forEach((l) => l());
  }
});

export function onNetChange(l: L) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useOnline() {
  return useSyncExternalStore(onNetChange, () => net.online, () => true);
}
