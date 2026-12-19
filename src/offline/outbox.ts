/* Punch outbox. A punch that cannot reach the server (no network, server
   down) is saved on the phone with its own time and an id, then sent in order
   when the network comes back or the app returns to the foreground.
   A refusal from the server (4xx: outside the zone, wrong state...) is final
   and shown to the employee; only network errors and 5xx are retried. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { ApiError, type Direction } from "../../vendor/api-client/index.ts";
import { onNetChange, net } from "./net";

export type Queued = {
  client_id: string;
  direction: Direction;
  occurred_at: string;
  latitude?: number;
  longitude?: number;
  accuracy_m?: number;
  mocked?: boolean;
  status: "pending" | "failed";
  error?: string;
  attempts: number;
};

export type Sender = (q: Queued) => Promise<unknown>;

const KEY = "waqti.outbox.v1";
let items: Queued[] = [];
let loaded = false;
let sender: Sender | null = null;
let flushing = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function persist() {
  await AsyncStorage.setItem(KEY, JSON.stringify(items));
  emit();
}

export async function loadOutbox() {
  if (loaded) return;
  const raw = await AsyncStorage.getItem(KEY);
  items = raw ? (JSON.parse(raw) as Queued[]) : [];
  loaded = true;
  emit();
}

export function newClientId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueue(q: Omit<Queued, "status" | "attempts">) {
  await loadOutbox();
  items = [...items, { ...q, status: "pending", attempts: 0 }];
  await persist();
}

export async function dismiss(client_id: string) {
  items = items.filter((i) => i.client_id !== client_id);
  await persist();
}

export async function clearOutbox() {
  items = [];
  await persist();
}

export const isNetworkError = (e: unknown) => !(e instanceof ApiError) || e.status >= 500;

/** Sends pending punches in order. Stops at the first network failure. */
export async function flush(): Promise<number> {
  if (!sender || flushing || !net.online) return 0;
  await loadOutbox();
  flushing = true;
  let sent = 0;
  try {
    for (const q of items.filter((i) => i.status === "pending")) {
      try {
        await sender(q);
        items = items.filter((i) => i.client_id !== q.client_id);
        sent++;
      } catch (e) {
        if (isNetworkError(e)) {
          items = items.map((i) => (i.client_id === q.client_id ? { ...i, attempts: i.attempts + 1 } : i));
          break;
        }
        items = items.map((i) => (i.client_id === q.client_id ? { ...i, status: "failed", error: (e as ApiError).code } : i));
      }
    }
  } finally {
    flushing = false;
    await persist();
  }
  if (sent) sentListeners.forEach((l) => l(sent));
  return sent;
}

const sentListeners = new Set<(n: number) => void>();
export function onSent(l: (n: number) => void) {
  sentListeners.add(l);
  return () => sentListeners.delete(l);
}

let started = false;
export function startOutbox(send: Sender) {
  sender = send;
  if (started) return;
  started = true;
  onNetChange(() => void flush());
  AppState.addEventListener("change", (s) => s === "active" && void flush());
  setInterval(() => void flush(), 30_000);
  void loadOutbox().then(flush);
}

export function useOutbox(): Queued[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items,
    () => items,
  );
}
