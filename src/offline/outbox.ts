/* Punch outbox: the only road a punch takes to the server, online or not.

   Rules it keeps:
   1. Saved first. A punch is written to the phone's storage before any
      network attempt. If the app is killed a millisecond later, the punch is
      still there at the next start.
   2. Sent once. Every punch has a `client_id` made on the phone. The server
      records a given client_id once and answers a retry with the same punch
      (`replayed`), so sending again after a timeout or a crash is safe.
   3. Sent as its owner. Each punch carries the scope (server + employee) of
      the account that made it and is only sent by a sender registered for
      that same scope. Another account's punches stay on the phone untouched.
   4. In order. Punches of an account go out oldest first. A network failure
      stops the pass (nothing overtakes the punch that failed) and is retried
      with exponential backoff. A final refusal from the server does not stop
      the pass: the server judges each punch on its own, and the refused one
      stays visible with the server's reason until the employee removes it.
   5. Nothing silently lost. Unreadable storage is copied aside before
      anything is written; a failed write is reported; signing out keeps
      unsent punches for the next sign-in of the same account.

   States of a punch:
     pending      on the phone, to be sent (or being retried)
     needs_login  the server answered 401: kept, sent after signing in again
     sent         confirmed by the server; kept a short while so the screen
                  can show it until the server's own list contains it
     refused      final refusal (4xx with a Waqti error code); kept until dismissed

   Storage: one key, `waqti.outbox.v2` = { v: 2, items: Item[] }, rewritten
   whole at each change (one write = one consistent state). */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { ApiError, type Direction } from "../../vendor/api-client/index.ts";
import { net, onNetChange } from "./net";

export const OUTBOX_KEY = "waqti.outbox.v2";
export const OUTBOX_KEY_V1 = "waqti.outbox.v1";
export const OUTBOX_CORRUPT_PREFIX = "waqti.outbox.corrupt.";
/** Scope given to punches migrated from v1 until an account claims them. */
export const LEGACY_SCOPE = "legacy";

export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DIRECTIONS: readonly Direction[] = ["in", "out", "break_start", "break_end"];

/** A send that has not answered after this long is given up and retried (same client_id). */
export const SEND_DEADLINE_MS = 30_000;
/** How long a punch waits for its GPS position before leaving without it. */
export const FIX_WAIT_MS = 45_000;
/** A confirmed punch is forgotten after this long even if the server list never showed it. */
const SENT_KEEP_MS = 36 * 3600_000;
const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_CAP_MS = 5 * 60_000;

export type ItemStatus = "pending" | "needs_login" | "sent" | "refused";

export type Item = {
  client_id: string;
  /** Server + employee the punch belongs to (see `scopeOf` in state/session). */
  scope: string;
  direction: Direction;
  /** The phone's clock when the employee confirmed. Never changes: every retry sends the same time. */
  occurred_at: string;
  /** Same as occurred_at (kept apart for queues written by earlier builds). */
  device_at: string;
  /** How far the phone's clock was from the server's when the punch was made, as last measured (0 = unknown or
      negligible). For support only: it is not applied; the server corrects from `sent_at`. */
  clock_offset_ms: number;
  latitude?: number;
  longitude?: number;
  accuracy_m?: number;
  mocked?: boolean;
  app_version?: string;
  /** Still waiting for the GPS position: not sent yet. */
  awaiting_fix?: boolean;
  status: ItemStatus;
  attempts: number;
  last_error?: { kind: "network" | "timeout" | "server"; status?: number; at: string };
  refusal?: { status: number; code: string; details?: unknown; at: string };
  server?: { id?: string; local_date?: string; local_min?: number; received_at?: string; flags?: string[]; replayed?: boolean; merged?: boolean; at: string };
};

export type NewPunch = Pick<Item, "client_id" | "scope" | "direction" | "occurred_at"> &
  Partial<Pick<Item, "device_at" | "clock_offset_ms" | "latitude" | "longitude" | "accuracy_m" | "mocked" | "app_version">>;

export type Fix = Pick<Item, "latitude" | "longitude" | "accuracy_m" | "mocked">;

/** Sends one punch. Resolves with the server's punch; rejects with ApiError or a network error.
    `queued` is false only for the first attempt made right after the employee confirmed (they are looking
    at the screen, so the server may refuse it for its place in the sequence); any later send is true and
    is always recorded by the server. */
export type Sender = (q: Item, ctx: { queued: boolean }) => Promise<unknown>;

/** A first attempt counts as "live" only this long after the tap (it may have waited for the position). */
export const LIVE_WINDOW_MS = 90_000;

export type StorageProblem = "corrupt" | "write" | "read";

export type OutboxView = {
  scope: string | null;
  /** This account's punches, oldest first. */
  items: Item[];
  /** Not yet confirmed by the server (pending + needs_login). */
  unsent: number;
  needsLogin: boolean;
  refused: Item[];
  /** Unsent punches of other accounts kept on this phone. */
  others: number;
  syncing: boolean;
  sendingId: string | null;
  nextRetryAt: number | null;
  lastError: Item["last_error"] | null;
  storageProblem: StorageProblem | null;
};

// ---------- ids ----------

let idCounter = 0;
/** A new idempotency key: 8-64 chars of [A-Za-z0-9_-], unique (a v4 UUID when the platform has one). */
export function newClientId(): string {
  try {
    const u = Crypto.randomUUID();
    if (typeof u === "string" && CLIENT_ID_RE.test(u)) return u;
  } catch {
    /* fall through */
  }
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => unknown } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${Date.now().toString(36)}-${hex}-${(idCounter++).toString(36)}`;
}

// ---------- what an error means ----------

export type Verdict = "retry" | "needs_login" | "refused";

/** Network trouble and overloaded servers are retried; 401 waits for a sign-in; a Waqti refusal is final. */
export function classify(e: unknown): Verdict {
  if (!(e instanceof ApiError)) return "retry"; // no answer: network, timeout, unreadable body
  if (e.status === 401) return "needs_login";
  if (e.status >= 500 || e.status === 408 || e.status === 425 || e.status === 429) return "retry";
  // A 4xx without the API's error envelope was written by something on the way
  // (proxy, captive portal), not by Waqti: never drop a punch on its word.
  if (e.code === "http_error") return "retry";
  return "refused";
}

/** Exponential backoff with jitter: 1-2 s, 2-4 s, 4-8 s ... capped at 5 min. */
export function backoffMs(attempts: number, rand: () => number = Math.random): number {
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, Math.min(attempts, 30) - 1));
  return Math.round(base / 2 + (rand() * base) / 2);
}

class DeadlineError extends Error {}

function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineError("send deadline")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// ---------- state ----------

let all: Item[] = [];
let loading: Promise<void> | null = null;
/** True when the stored queue could not be read at start: it is merged in before the first write. */
let unread = false;
let storageProblem: StorageProblem | null = null;
let writes: Promise<unknown> = Promise.resolve();

let active: { scope: string; send: Sender } | null = null;
let running: Promise<void> | null = null;
let runSeq = 0;
let rerun = false;
let manual = false;
let sendingId: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let nextRetryAt: number | null = null;
const fixTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Punches made since this start of the app: only they can still be "live". */
const fresh = new Set<string>();

const listeners = new Set<() => void>();
const sentListeners = new Set<(n: number) => void>();
const refusedListeners = new Set<(q: Item) => void>();

const isUnsent = (i: Item) => i.status === "pending" || i.status === "needs_login";

function compute(): OutboxView {
  const scope = active?.scope ?? null;
  const items = scope ? all.filter((i) => i.scope === scope) : [];
  const head = items.find(isUnsent);
  return {
    scope,
    items,
    unsent: items.filter(isUnsent).length,
    needsLogin: items.some((i) => i.status === "needs_login"),
    refused: items.filter((i) => i.status === "refused"),
    others: all.filter((i) => i.scope !== scope && isUnsent(i)).length,
    syncing: running !== null,
    sendingId,
    nextRetryAt,
    lastError: head?.last_error ?? null,
    storageProblem,
  };
}
let view: OutboxView = compute();
function refresh() {
  view = compute();
  listeners.forEach((l) => l());
}

// ---------- storage ----------

function sane(x: unknown): Item | null {
  if (!x || typeof x !== "object") return null;
  const i = x as Partial<Item>;
  if (typeof i.client_id !== "string" || !i.client_id) return null;
  if (typeof i.scope !== "string" || !i.scope) return null;
  if (!DIRECTIONS.includes(i.direction as Direction)) return null;
  if (typeof i.occurred_at !== "string" || Number.isNaN(Date.parse(i.occurred_at))) return null;
  const status: ItemStatus = i.status === "needs_login" || i.status === "sent" || i.status === "refused" ? i.status : "pending";
  return {
    ...(i as Item),
    status,
    attempts: typeof i.attempts === "number" && i.attempts >= 0 ? i.attempts : 0,
    device_at: typeof i.device_at === "string" ? i.device_at : i.occurred_at,
    clock_offset_ms: typeof i.clock_offset_ms === "number" ? i.clock_offset_ms : 0,
  };
}

/** Reads a stored queue. `bad` is true when anything in it could not be understood. */
function parseStore(raw: string): { items: Item[]; bad: boolean } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { items: [], bad: true };
  }
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : null;
  if (!list) return { items: [], bad: true };
  const items: Item[] = [];
  const seen = new Set<string>();
  let bad = false;
  for (const x of list) {
    const i = sane(x);
    if (!i) bad = true;
    else if (!seen.has(i.client_id)) {
      seen.add(i.client_id);
      items.push(i);
    }
  }
  return { items, bad };
}

/** The v1 queue had no scope and called a final refusal "failed". */
function parseV1(raw: string): { items: Item[]; bad: boolean } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { items: [], bad: true };
  }
  if (!Array.isArray(data)) return { items: [], bad: true };
  const items: Item[] = [];
  let bad = false;
  for (const x of data as Record<string, unknown>[]) {
    const failed = x?.status === "failed";
    const i = sane({
      ...x,
      scope: LEGACY_SCOPE,
      status: failed ? "refused" : "pending",
      refusal: failed ? { status: 0, code: typeof x.error === "string" ? x.error : "unknown", at: new Date().toISOString() } : undefined,
    });
    if (i) items.push(i);
    else bad = true;
  }
  return { items, bad };
}

/** Keeps a copy of a queue we could not fully read, so nothing is ever wiped. */
async function setAside(raw: string) {
  storageProblem = "corrupt";
  try {
    await AsyncStorage.setItem(`${OUTBOX_CORRUPT_PREFIX}${Date.now()}`, raw);
  } catch {
    /* storage is failing as a whole; the problem is shown to the employee */
  }
}

function merge(first: Item[], then: Item[]): Item[] {
  const ids = new Set(first.map((i) => i.client_id));
  return [...first, ...then.filter((i) => !ids.has(i.client_id))];
}

/** Applies a new state in memory at once and writes it. Resolves true once it is on the phone's storage. */
function commit(next: Item[]): Promise<boolean> {
  all = next;
  refresh();
  const p = writes.then(async () => {
    try {
      if (unread) {
        // The queue could not be read at start: read it now so this write does not erase it.
        const raw = await AsyncStorage.getItem(OUTBOX_KEY);
        if (raw != null) {
          const old = parseStore(raw);
          if (old.bad) await setAside(raw);
          all = merge(old.items, all);
        }
        unread = false;
      }
      await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify({ v: 2, items: all }));
      if (storageProblem === "write" || storageProblem === "read") storageProblem = null;
      refresh();
      return true;
    } catch {
      storageProblem = "write";
      refresh();
      return false;
    }
  });
  writes = p;
  return p;
}

const patch = (id: string, f: (i: Item) => Item) => all.map((i) => (i.client_id === id ? f(i) : i));

async function doLoad() {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(OUTBOX_KEY);
  } catch {
    unread = true;
    storageProblem = "read";
  }
  let loaded: Item[] = [];
  let dirty = false;
  if (raw != null) {
    const s = parseStore(raw);
    if (s.bad) {
      await setAside(raw);
      dirty = true;
    }
    loaded = s.items;
  } else if (!unread) {
    let old: string | null = null;
    try {
      old = await AsyncStorage.getItem(OUTBOX_KEY_V1);
    } catch {
      /* nothing to migrate that we can read */
    }
    if (old != null) {
      const m = parseV1(old);
      if (m.bad) await setAside(old);
      loaded = m.items;
      dirty = true;
    }
  }
  // A punch that was still waiting for its position when the app stopped leaves without it.
  if (loaded.some((i) => i.awaiting_fix)) {
    loaded = loaded.map((i) => (i.awaiting_fix ? { ...i, awaiting_fix: false } : i));
    dirty = true;
  }
  const kept = loaded.filter((i) => !expired(i));
  if (kept.length !== loaded.length) dirty = true;
  // Punches saved while this load was running come after the stored ones.
  const next = merge(kept, all);
  if (dirty || next.length !== kept.length) {
    const ok = await commit(next);
    if (ok) await AsyncStorage.removeItem(OUTBOX_KEY_V1).catch(() => undefined);
  } else {
    all = next;
    refresh();
  }
}

const expired = (i: Item) => i.status === "sent" && Date.now() - Date.parse(i.server?.at ?? i.occurred_at) > SENT_KEEP_MS;

export function loadOutbox(): Promise<void> {
  return (loading ??= doLoad());
}

// ---------- writing punches ----------

/** Saves a punch on the phone. Resolves once it is stored (`durable` false if the phone's storage refused the write:
    the punch is then only in memory, and the screen must say so). Does not need the network. */
export async function enqueue(p: NewPunch, opts: { awaitingFix?: boolean } = {}): Promise<{ item: Item; durable: boolean }> {
  if (!CLIENT_ID_RE.test(p.client_id)) throw new Error("invalid client_id");
  if (!p.scope || p.scope === LEGACY_SCOPE) throw new Error("a punch needs the scope of its account");
  await loadOutbox();
  const existing = all.find((i) => i.client_id === p.client_id);
  if (existing) return { item: existing, durable: true };
  const item: Item = {
    ...p,
    device_at: p.device_at ?? p.occurred_at,
    clock_offset_ms: p.clock_offset_ms ?? 0,
    awaiting_fix: opts.awaitingFix || undefined,
    status: "pending",
    attempts: 0,
  };
  fresh.add(item.client_id);
  const durable = await commit([...all, item]);
  if (opts.awaitingFix) {
    fixTimers.set(
      item.client_id,
      setTimeout(() => void release(item.client_id), FIX_WAIT_MS),
    );
  } else void flush();
  return { item, durable };
}

/** The position has arrived (or will not): the punch may leave. */
export async function release(client_id: string, fix?: Fix) {
  const timer = fixTimers.get(client_id);
  if (timer) clearTimeout(timer);
  fixTimers.delete(client_id);
  const q = all.find((i) => i.client_id === client_id);
  if (!q) return;
  // Once a send has started the body is fixed: a late position is not added.
  const open = q.status === "pending" && sendingId !== client_id && q.attempts === 0;
  if (q.awaiting_fix || (fix && open)) {
    await commit(patch(client_id, (i) => ({ ...i, ...(fix && open ? fix : {}), awaiting_fix: undefined })));
  }
  void flush();
}

/** Removes a refused punch the employee has read (or a confirmed one). Unsent punches cannot be dismissed. */
export async function dismiss(client_id: string) {
  await commit(all.filter((i) => i.client_id !== client_id || isUnsent(i)));
}

/** Forgets confirmed punches that the server's own list now shows (by client_id or server id). */
export function confirmSeen(ids: Iterable<string>) {
  const seen = ids instanceof Set ? (ids as Set<string>) : new Set(ids);
  if (!all.some((i) => i.status === "sent" && (seen.has(i.client_id) || (i.server?.id !== undefined && seen.has(i.server.id))))) return;
  void commit(all.filter((i) => !(i.status === "sent" && (seen.has(i.client_id) || (i.server?.id !== undefined && seen.has(i.server.id))))));
}

/** Deletes everything of one scope. Only for the demo, whose data is thrown away with it. */
export async function purgeScope(scope: string) {
  await loadOutbox();
  await commit(all.filter((i) => i.scope !== scope));
}

// ---------- sending ----------

function clearRetry() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  nextRetryAt = null;
}

function scheduleRetry(ms: number) {
  clearRetry();
  nextRetryAt = Date.now() + ms;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    nextRetryAt = null;
    void flush();
  }, ms);
}

function serverInfo(res: unknown): NonNullable<Item["server"]> {
  const r = (res && typeof res === "object" ? res : {}) as Record<string, unknown>;
  return {
    id: typeof r.id === "string" ? r.id : undefined,
    local_date: typeof r.local_date === "string" ? r.local_date : undefined,
    local_min: typeof r.local_min === "number" ? r.local_min : undefined,
    received_at: typeof r.received_at === "string" ? r.received_at : undefined,
    flags: Array.isArray(r.flags) ? r.flags.filter((f): f is string => typeof f === "string") : undefined,
    replayed: r.replayed === true || undefined,
    merged: typeof r.merged_into === "string" || undefined,
    at: new Date().toISOString(),
  };
}

async function pass() {
  await loadOutbox();
  const act = active;
  if (!act) return;
  clearRetry();
  if (manual) {
    manual = false;
    // An explicit "sync now" tries again the punches that were waiting for a sign-in.
    if (all.some((i) => i.scope === act.scope && i.status === "needs_login"))
      await commit(all.map((i) => (i.scope === act.scope && i.status === "needs_login" ? { ...i, status: "pending" as const } : i)));
  }
  let sent = 0;
  for (;;) {
    // Saved first: never send a punch whose write to the phone's storage is still in progress.
    await writes;
    if (active !== act) break;
    const q = all.find((i) => i.scope === act.scope && isUnsent(i));
    if (!q || q.status === "needs_login" || q.awaiting_fix) break;
    sendingId = q.client_id;
    refresh();
    let res: unknown;
    let err: unknown;
    let ok = false;
    try {
      const live = q.attempts === 0 && fresh.has(q.client_id) && Math.abs(Date.now() - Date.parse(q.occurred_at)) <= LIVE_WINDOW_MS;
      fresh.delete(q.client_id); // one live attempt, ever
      res = await withDeadline(act.send(q, { queued: !live }), SEND_DEADLINE_MS);
      ok = true;
    } catch (e) {
      err = e;
    }
    sendingId = null;
    const at = new Date().toISOString();
    if (ok) {
      await commit(patch(q.client_id, (i) => ({ ...i, status: "sent", awaiting_fix: undefined, last_error: undefined, server: serverInfo(res) })));
      sent++;
      continue;
    }
    let verdict = classify(err);
    // A brand-new member's very first requests can be answered 403 "forbidden" while the server
    // finishes linking the account: ask twice more before believing it.
    if (verdict === "refused" && err instanceof ApiError && err.status === 403 && err.code === "forbidden" && q.attempts < 2) verdict = "retry";
    if (verdict === "refused") {
      const e = err as ApiError;
      await commit(patch(q.client_id, (i) => ({ ...i, status: "refused", last_error: undefined, refusal: { status: e.status, code: e.code, details: e.details, at } })));
      const now = all.find((i) => i.client_id === q.client_id);
      if (now) refusedListeners.forEach((l) => l(now));
      continue; // the server judges each punch on its own: later ones still go
    }
    if (verdict === "needs_login") {
      await commit(patch(q.client_id, (i) => ({ ...i, status: "needs_login", last_error: undefined })));
      break;
    }
    const attempts = q.attempts + 1;
    const kind = err instanceof ApiError ? "server" : err instanceof DeadlineError || (err as { name?: string } | null)?.name === "AbortError" ? "timeout" : "network";
    await commit(patch(q.client_id, (i) => ({ ...i, attempts, last_error: { kind, status: err instanceof ApiError ? err.status : undefined, at } })));
    if (active === act) scheduleRetry(backoffMs(attempts));
    break; // order matters: nothing overtakes the punch that could not be sent
  }
  if (all.some(expired)) await commit(all.filter((i) => !expired(i)));
  if (sent) sentListeners.forEach((l) => l(sent));
}

/** Sends what can be sent. Calls made while a pass is running are not lost: one more pass follows.
    `manual` (the "sync now" button) also retries punches that were waiting for a sign-in. */
export function flush(opts: { manual?: boolean } = {}): Promise<void> {
  if (opts.manual) manual = true;
  if (running) {
    rerun = true;
    return running;
  }
  const id = ++runSeq;
  const run = (async () => {
    try {
      do {
        rerun = false;
        await pass();
      } while (rerun);
    } finally {
      if (runSeq === id) running = null;
      refresh();
    }
  })();
  running = run;
  refresh();
  return run;
}

/** Resolves when no pass is running. */
export const whenIdle = (): Promise<void> => running ?? Promise.resolve();

/** Waits until a punch is confirmed, refused or blocked, or until `ms` has passed. Returns what it is then. */
export function waitSettled(client_id: string, ms: number): Promise<Item | undefined> {
  return new Promise((resolve) => {
    const get = () => all.find((i) => i.client_id === client_id);
    const settled = () => {
      const q = get();
      return !q || q.status !== "pending" || q.attempts > 0;
    };
    const done = () => {
      clearTimeout(timer);
      listeners.delete(check);
      resolve(get());
    };
    const check = () => {
      if (settled()) done();
    };
    const timer = setTimeout(done, ms);
    listeners.add(check);
    check();
  });
}

export function onSent(l: (n: number) => void) {
  sentListeners.add(l);
  return () => {
    sentListeners.delete(l);
  };
}

export function onRefused(l: (q: Item) => void) {
  refusedListeners.add(l);
  return () => {
    refusedListeners.delete(l);
  };
}

// ---------- accounts ----------

let triggers = false;
function ensureTriggers() {
  if (triggers) return;
  triggers = true;
  onNetChange(() => {
    if (net.online) void flush();
  });
  AppState.addEventListener("change", (s) => {
    if (s === "active") void flush();
  });
}

/** Opens the outbox for the signed-in account. Only punches of `scope` are sent, with `send`.
    Returns the function that closes it (sign-out, or another account). */
export function activate(scope: string, send: Sender): () => void {
  const mine = { scope, send };
  active = mine;
  clearRetry();
  ensureTriggers();
  refresh();
  void loadOutbox().then(async () => {
    if (active !== mine) return;
    // v1 had one queue and emptied it at sign-out, so what it left belongs to the account signed in now.
    // A fresh sign-in is also the moment to retry punches that were waiting for one.
    const claim = (i: Item) => i.scope === LEGACY_SCOPE || (i.scope === scope && i.status === "needs_login");
    if (all.some(claim)) await commit(all.map((i) => (claim(i) ? { ...i, scope, status: i.status === "needs_login" ? ("pending" as const) : i.status } : i)));
    else refresh();
    if (active === mine) void flush();
  });
  return () => {
    if (active !== mine) return;
    active = null;
    clearRetry();
    refresh();
  };
}

/** Closes the outbox whoever opened it (first step of a sign-out or of a change of account). Nothing is deleted. */
export function deactivate() {
  active = null;
  clearRetry();
  refresh();
}

export function useOutbox(): OutboxView {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => view,
    () => view,
  );
}

export const outboxView = () => view;

/** Counts the unsent punches of a scope (used before sign-out). */
export async function unsentFor(scope: string): Promise<number> {
  await loadOutbox();
  return all.filter((i) => i.scope === scope && isUnsent(i)).length;
}

/** Tests only: forget everything in memory, as a killed app would. Storage is left as it is. */
export function __resetOutboxForTests() {
  all = [];
  loading = null;
  unread = false;
  storageProblem = null;
  writes = Promise.resolve();
  active = null;
  running = null;
  runSeq++;
  rerun = false;
  manual = false;
  sendingId = null;
  clearRetry();
  fixTimers.forEach((t) => clearTimeout(t));
  fixTimers.clear();
  fresh.clear();
  sentListeners.clear();
  refusedListeners.clear();
  view = compute();
}
