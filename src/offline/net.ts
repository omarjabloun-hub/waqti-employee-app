/* Is the company's server reachable? Shared by the API layer, the outbox and
   the UI.

   "Online" means: the last attempt to talk to the configured server got an
   answer from it. It does NOT mean "the phone has internet": a company server
   on the office network works without internet, and a phone with internet
   may not reach a server that is down.

     reach   unknown   nothing tried yet (or the network just changed): we
                       assume the server can be reached and try
             up        the server answered the last request
             down      the last request got no answer (network error, timeout,
                       or an answer that did not come from Waqti)

   The phone's own network status (NetInfo) is only a hint:
   - no network interface at all (airplane mode) → offline at once, without
     waiting for a request to time out;
   - any change of network → back to "unknown", and everyone who is waiting
     (the outbox, the screens) tries again.

   While the server is "down" and the app is open, a light probe
   (GET /healthz, given by the session) asks again with a growing delay, so
   the app comes back online by itself even when nothing else is being sent.

   The outbox never waits for this module: it keeps its own retry timer. */
import NetInfo from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

type L = () => void;
type Reach = "unknown" | "up" | "down";

const listeners = new Set<L>();
/** `online` is what the UI shows; read it, never write it. */
export const net = { online: true };

let reach: Reach = "unknown";
/** NetInfo's hint: false only when the phone has no network interface up. */
let link = true;
let simulated = false;
let origin: string | null = null;
let probe: (() => Promise<boolean>) | null = null;
let probeTimer: ReturnType<typeof setTimeout> | null = null;
let probeDelay = 0;
let probing = false;
/** The app is in front (probing in the background would only use battery). */
let foreground = true;

export const PROBE_FIRST_MS = 5_000;
export const PROBE_MAX_MS = 60_000;

function stopProbe() {
  if (probeTimer) clearTimeout(probeTimer);
  probeTimer = null;
  probeDelay = 0;
}

function scheduleProbe() {
  if (probeTimer || !probe || reach !== "down" || !link || simulated) return;
  if (!foreground) return;
  probeDelay = probeDelay ? Math.min(PROBE_MAX_MS, probeDelay * 2) : PROBE_FIRST_MS;
  probeTimer = setTimeout(() => {
    probeTimer = null;
    void runProbe();
  }, probeDelay);
}

async function runProbe() {
  const p = probe;
  const o = origin;
  if (!p || probing || reach !== "down") return;
  probing = true;
  let ok = false;
  try {
    ok = await p();
  } catch {
    ok = false;
  }
  probing = false;
  if (probe !== p || origin !== o) return;
  if (ok) set("up");
  else scheduleProbe();
}

/** Recomputes `online`; tells listeners when it changed, or when `kick` asks them to try again anyway. */
function apply(kick = false) {
  const online = !simulated && link && reach !== "down";
  const changed = online !== net.online;
  net.online = online;
  if (online) stopProbe();
  else scheduleProbe();
  if (changed || kick) listeners.forEach((l) => l());
}

function set(r: Reach, kick = false) {
  reach = r;
  apply(kick);
}

NetInfo.addEventListener((s) => {
  const up = s.isConnected !== false;
  const was = link;
  link = up;
  // The network changed: what we knew about the server is out of date. Try again.
  if (up && reach === "down") reach = "unknown";
  apply(up && !was);
});

AppState.addEventListener("change", (s) => {
  foreground = s === "active";
  if (!foreground) {
    stopProbe();
    return;
  }
  // Back in front: ask now rather than at the end of a long delay.
  if (reach === "down" && link && !simulated) {
    stopProbe();
    void runProbe();
  }
});

/** Which server we are talking about (null when signed out) and how to ask it whether it is there. */
export function setServer(o: string | null, p: (() => Promise<boolean>) | null) {
  if (o === origin && p === probe) return;
  origin = o;
  probe = p;
  stopProbe();
  set("unknown");
}

/** Called by the API layer after each request to the server `o`: did the server itself answer? */
export function noteReach(o: string, answered: boolean) {
  if (o !== origin) return;
  set(answered ? "up" : "down");
}

/** The phone has a network interface up and no outage is being simulated. (The demo "server" is reachable exactly then.) */
export const linkUp = () => link && !simulated;

export function onNetChange(l: L) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useOnline() {
  return useSyncExternalStore(onNetChange, () => net.online, () => true);
}

/** Demo only: behave as if the phone had no network (the demo API then fails like a real network). */
export function simulateOffline(on: boolean) {
  const was = simulated;
  simulated = on;
  if (!on && reach === "down") reach = "unknown";
  apply(was && !on);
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

/** Tests only. */
export function __resetNetForTests() {
  stopProbe();
  reach = "unknown";
  link = true;
  simulated = false;
  origin = null;
  probe = null;
  probing = false;
  foreground = true;
  net.online = true;
}
/** Tests only: what NetInfo would report. */
export function __setLinkForTests(up: boolean) {
  const was = link;
  link = up;
  if (up && reach === "down") reach = "unknown";
  apply(up && !was);
}
