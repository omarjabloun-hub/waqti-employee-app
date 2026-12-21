/* Punch outbox: the only road a punch takes to the server, online or not.

   Rules it keeps:
   1. Saved first. A punch is written to the phone's storage before any
      network attempt. If the app is killed a millisecond later, the punch is
      still there at the next start.
   2. Sent once. Every punch has a `client_id` made on the phone. The server
      records a given client_id once and answers a retry with the same punch
      (`replayed`), so sending again after a timeout or a crash is safe.
   3. Sent as its owner. Each punch carries the scope (server + company +
      user) of the account that made it and is only sent by a sender
      registered for that same scope. Another account's punches stay on the
      phone untouched.
   4. In order. Punches of an account go out oldest first. A failure to reach
      the server stops the pass (nothing overtakes the punch that failed) and
      is retried with exponential backoff. A final refusal from the server
      does not stop the pass: the server judges each punch on its own.
   5. Never stuck in silence. A punch the server keeps answering with
      something that is not a Waqti answer (a 404/405 from a proxy, a 2xx
      that is not a punch) or with a server error is tried a few times, then
      set aside as "blocked": it is shown to the employee ("contact support"),
      it no longer holds back the punches behind it, it can never be removed
      by hand, and it is tried again by itself (at start, on "sync now", after
      any punch gets through, and every quarter of an hour).
   6. Nothing silently lost. Unreadable storage is copied aside before
      anything is written; a failed write is retried after freeing the read
      cache, then reported; signing out keeps unsent punches for the next
      sign-in of the same account.

   States of a punch:
     pending      on the phone, to be sent (or being retried)
     needs_login  the server answered 401 (in its own words): kept, sent
                  after signing in again or as soon as the session works
     blocked      see rule 5; also a stored punch that cannot be sent as it is
     sent         recorded by the server and counted; kept a short while so
                  the screen can show it until the server's list contains it
     held         recorded by the server but NOT counted: its time could not
                  be believed, the manager must validate it (the server filed
                  a correction request). Shown as "à valider".
     refused      final refusal (4xx with a Waqti error code); kept until
                  dismissed

   Live or queued: the first attempt of a punch is "live" (`queued: false`,
   the server may refuse it for its place in the sequence or its position)
   only while the employee is still waiting for the answer: within 60 s of
   the tap, nothing older still unsent, and before the screen has said "saved
   on the phone". Any other send says `queued: true` and is always recorded.

   Storage: one key, `waqti.outbox.v2` = { v: 2, rev, items: Item[] },
   rewritten whole at each change (one write = one consistent state) and
   sealed with the key of this install (offline/vault.ts). A queue written in
   clear by an earlier build is read as it is and sealed by the write that
   follows. A sealed queue that does not open (the key is gone, or the value
   was damaged) is copied aside untouched and reported; while the key cannot
   be read at all, the stored queue is left alone. On the
   web (previews only) several tabs share that key: a tab re-reads and merges
   before it writes (under a Web Lock when the browser has them) and adopts
   what another tab wrote. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { ApiError, type Direction } from "../../vendor/api-client/index.ts";
import { net, onNetChange } from "./net";
import { dropCache, timed } from "./storage";
import { VaultOpenError, isSealed, open, seal, vaultEnabled } from "./vault";
import { uptimeNow, type Uptime } from "./uptime";

export const OUTBOX_KEY = "waqti.outbox.v2";
export const OUTBOX_KEY_V1 = "waqti.outbox.v1";
export const OUTBOX_CORRUPT_PREFIX = "waqti.outbox.corrupt.";
/** Scope given to punches migrated from v1 until an account claims them. */
export const LEGACY_SCOPE = "legacy";

export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DIRECTIONS: readonly Direction[] = ["in", "out", "break_start", "break_end"];

/** A send that has not answered after this long is given up and retried (same client_id). */
export const SEND_DEADLINE_MS = 30_000;
/** A live send is given up sooner: the employee is told "saved on the phone" and the retry is a queued one. */
export const LIVE_DEADLINE_MS = 8_000;
/** How long a punch waits for its GPS position before leaving without it. */
export const FIX_WAIT_MS = 45_000;
/** A confirmed punch is forgotten after this long even if the server list never showed it. */
const SENT_KEEP_MS = 36 * 3600_000;
/** A punch awaiting the manager's validation stays visible this long (unless the employee removes it). */
export const HELD_KEEP_MS = 14 * 24 * 3600_000;
/** Answers that are not Waqti's (4xx without its error envelope, a 2xx that is not a punch) before a punch is set aside. */
export const STUCK_LIMIT = 5;
/** Server errors (5xx) answered to the same punch before it is set aside. */
export const SERVER_STUCK_LIMIT = 12;
/** Blocked punches are tried again this often. */
export const BLOCKED_RETRY_MS = 15 * 60_000;
const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_CAP_MS = 5 * 60_000;

export type ItemStatus = "pending" | "needs_login" | "blocked" | "sent" | "held" | "refused";

export type Item = {
  client_id: string;
  /** Server + company + user the punch belongs to (see `scopeOf` in state/client). */
  scope: string;
  /** The scope it was stored under by an earlier build, kept for support. */
  scope_was?: string;
  direction: Direction;
  /** The phone's clock when the employee confirmed. Never changes: every retry sends the same time. */
  occurred_at: string;
  /** Same as occurred_at (kept apart for queues written by earlier builds). */
  device_at: string;
  /** How far the phone's clock was from the server's when the punch was made, as last measured (0 = unknown or
      negligible). For support only: it is not applied; the server corrects from `sent_at`. */
  clock_offset_ms: number;
  /** The phone's uptime (sleep included) at the tap, and the boot it was read in: see offline/uptime. */
  mono_ms?: number;
  boot_id?: string;
  latitude?: number;
  longitude?: number;
  accuracy_m?: number;
  mocked?: boolean;
  app_version?: string;
  /** Still waiting for the GPS position: not sent yet. */
  awaiting_fix?: boolean;
  status: ItemStatus;
  attempts: number;
  /** Answers in a row that were not a usable Waqti answer (see STUCK_LIMIT, SERVER_STUCK_LIMIT). */
  stuck?: number;
  last_error?: { kind: "network" | "timeout" | "server" | "answer"; status?: number; at: string };
  refusal?: { status: number; code: string; details?: unknown; at: string };
  /** Why it was set aside: `http` a 4xx that is not Waqti's, `server` 5xx again and again, `answer` a 2xx that is
      not this punch, `invalid` the stored punch cannot be sent as it is. */
  blocked?: { reason: "http" | "server" | "answer" | "invalid"; status?: number; at: string };
  server?: {
    id?: string;
    /** When the server says it happened (its corrected time), and the same in company-local terms. */
    occurred_at?: string;
    local_date?: string;
    local_min?: number;
    received_at?: string;
    flags?: string[];
    replayed?: boolean;
    merged?: boolean;
    /** The server keeps it without counting it. With `fix_request_id`: awaiting the manager. */
    voided?: boolean;
    fix_request_id?: string;
    at: string;
  };
};

export type NewPunch = Pick<Item, "client_id" | "scope" | "direction" | "occurred_at"> &
  Partial<Pick<Item, "device_at" | "clock_offset_ms" | "mono_ms" | "boot_id" | "latitude" | "longitude" | "accuracy_m" | "mocked" | "app_version">>;

export type Fix = Pick<Item, "latitude" | "longitude" | "accuracy_m" | "mocked">;

/** Sends one punch. Resolves with the server's punch; rejects with ApiError or a network error.
    `queued` is false only for the live attempt (see the top of this file); any other send is true and
    is always recorded by the server. */
export type Sender = (q: Item, ctx: { queued: boolean }) => Promise<unknown>;

/** A first attempt counts as "live" only this long after the tap: the server's own limit (DOUBLE_TAP, 60 s)
    for believing that the employee is in front of the screen. */
export const LIVE_WINDOW_MS = 60_000;

export type StorageProblem = "corrupt" | "write" | "read";

export type OutboxView = {
  scope: string | null;
  /** This account's punches, oldest first. */
  items: Item[];
  /** False until the phone's storage has been read: before that, "nothing to send" is not known. */
  loaded: boolean;
  /** Not yet on the server (pending + needs_login + blocked). */
  unsent: number;
  needsLogin: boolean;
  refused: Item[];
  /** Set aside after repeated unusable answers, or unsendable as stored. */
  blocked: Item[];
  /** Recorded by the server, awaiting the manager's validation: not counted yet. */
  held: Item[];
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

export type Verdict = "retry" | "stuck" | "needs_login" | "refused";

/** What a failed send means.
    retry        no answer at all (network, timeout, unreadable body), or the server is overloaded or broken (5xx):
                 try again later, nothing overtakes;
    stuck        a 4xx that does not carry Waqti's error envelope (a proxy, a captive portal, a wrong path): it was
                 not Waqti's word, so the punch is never dropped on it, but it must not hold the queue for ever;
    needs_login  Waqti itself says the session is no longer valid;
    refused      Waqti's final answer. */
export function classify(e: unknown): Verdict {
  if (!(e instanceof ApiError)) return "retry";
  if (e.status >= 500 || e.status === 408 || e.status === 425 || e.status === 429) return "retry";
  if (e.code === "http_error") return "stuck";
  if (e.status === 401) return "needs_login";
  return "refused";
}

/** A 2xx only counts when it is this punch: an id, and the direction that was sent. */
export function isAck(res: unknown, q: Pick<Item, "direction">): boolean {
  if (!res || typeof res !== "object") return false;
  const r = res as { id?: unknown; direction?: unknown };
  return typeof r.id === "string" && r.id.length > 0 && r.direction === q.direction;
}

/** Exponential backoff with jitter: 1-2 s, 2-4 s, 4-8 s ... capped at 5 min. */
export function backoffMs(attempts: number, rand: () => number = Math.random): number {
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, Math.min(attempts, 30) - 1));
  return Math.round(base / 2 + (rand() * base) / 2);
}

class DeadlineError extends Error {}

/** `p` with a time limit. `giveUp()` ends the wait at once (the request itself cannot be recalled:
    whatever it does on the server is found again by the retry, which carries the same client_id). */
function withDeadline<T>(p: Promise<T>, ms: number): { promise: Promise<T>; giveUp: () => void } {
  let giveUp = () => undefined as void;
  const promise = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineError("send deadline")), ms);
    giveUp = () => {
      clearTimeout(timer);
      reject(new DeadlineError("given up"));
    };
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
  return { promise, giveUp };
}

// ---------- state ----------

let all: Item[] = [];
let loading: Promise<void> | null = null;
let loaded = false;
/** True when the stored queue could not be read at start: it is merged in before the first write. */
let unread = false;
let storageProblem: StorageProblem | null = null;
let writes: Promise<unknown> = Promise.resolve();
/** Web: the revision of the stored queue we last read or wrote, and who we are among the tabs. */
let lastRev: string | null = null;
const writer = Math.random().toString(36).slice(2, 10);
let revSeq = 0;
/** Ids this instance removed on purpose: another tab's copy must not bring them back. */
const removed = new Set<string>();
let crossTab = Platform.OS === "web";

type Active = { scope: string; send: Sender };
let active: Active | null = null;
let running: Promise<void> | null = null;
let runSeq = 0;
let rerun = false;
let manual = false;
/** Try the blocked punches again at the next pass. */
let retryBlocked = false;
let sendingId: string | null = null;
/** Ends the wait for the send in progress when it is a live one (see `toldSaved`). */
let giveUpLive: (() => void) | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let nextRetryAt: number | null = null;
let blockedTimer: ReturnType<typeof setTimeout> | null = null;
const fixTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Punches made since this start of the app that the employee is still waiting on: only they can be "live". */
const fresh = new Map<string, { wall: number; up: Uptime | null }>();

const listeners = new Set<() => void>();
const sentListeners = new Set<(n: number) => void>();
const refusedListeners = new Set<(q: Item) => void>();

/** Waiting to be sent, in order. */
const isQueued = (i: Item) => i.status === "pending" || i.status === "needs_login";
/** Not on the server yet. */
const isUnsent = (i: Item) => isQueued(i) || i.status === "blocked";
const retriable = (i: Item) => i.status === "blocked" && i.blocked?.reason !== "invalid";

function compute(): OutboxView {
  const scope = active?.scope ?? null;
  const items = scope ? all.filter((i) => i.scope === scope) : [];
  const head = items.find(isQueued);
  return {
    scope,
    items,
    loaded,
    unsent: items.filter(isUnsent).length,
    needsLogin: items.some((i) => i.status === "needs_login"),
    refused: items.filter((i) => i.status === "refused"),
    blocked: items.filter((i) => i.status === "blocked"),
    held: items.filter((i) => i.status === "held"),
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

const STATUSES: readonly ItemStatus[] = ["pending", "needs_login", "blocked", "sent", "held", "refused"];
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
let invalidSeq = 0;

/** Checks one stored punch. null: not a punch at all (the caller keeps a copy of the raw queue).
    A punch whose essentials are readable but that cannot be sent as it is (its client_id is not one the server
    accepts) is kept, visible and blocked: it is evidence, never dropped and never sent under another key. */
export function sane(x: unknown): Item | null {
  if (!x || typeof x !== "object") return null;
  const i = x as Partial<Item> & Record<string, unknown>;
  if (typeof i.scope !== "string" || !i.scope) return null;
  if (!DIRECTIONS.includes(i.direction as Direction)) return null;
  if (typeof i.occurred_at !== "string" || Number.isNaN(Date.parse(i.occurred_at))) return null;
  const idOk = typeof i.client_id === "string" && CLIENT_ID_RE.test(i.client_id);
  let status: ItemStatus = STATUSES.includes(i.status as ItemStatus) ? (i.status as ItemStatus) : "pending";
  let blocked = i.blocked && typeof i.blocked === "object" ? i.blocked : undefined;
  if (!idOk && (status === "pending" || status === "needs_login" || status === "blocked")) {
    status = "blocked";
    blocked = { reason: "invalid", at: blocked?.at ?? new Date().toISOString() };
  } else if (status === "blocked" && !blocked) blocked = { reason: "http", at: new Date().toISOString() };
  const position = finite(i.latitude) && finite(i.longitude) && Math.abs(i.latitude) <= 90 && Math.abs(i.longitude) <= 180;
  const uptime = finite(i.mono_ms) && i.mono_ms >= 0 && typeof i.boot_id === "string" && i.boot_id.length > 0;
  return {
    ...(i as Item),
    client_id: typeof i.client_id === "string" && i.client_id ? i.client_id : `invalid:${Date.now().toString(36)}:${invalidSeq++}`,
    status,
    blocked: status === "blocked" ? blocked : undefined,
    attempts: finite(i.attempts) && i.attempts >= 0 ? i.attempts : 0,
    stuck: finite(i.stuck) && i.stuck >= 0 ? i.stuck : undefined,
    device_at: typeof i.device_at === "string" ? i.device_at : i.occurred_at,
    clock_offset_ms: finite(i.clock_offset_ms) ? i.clock_offset_ms : 0,
    mono_ms: uptime ? i.mono_ms : undefined,
    boot_id: uptime ? i.boot_id : undefined,
    latitude: position ? i.latitude : undefined,
    longitude: position ? i.longitude : undefined,
    accuracy_m: position && finite(i.accuracy_m) && i.accuracy_m >= 0 ? i.accuracy_m : undefined,
    mocked: position && typeof i.mocked === "boolean" ? i.mocked : undefined,
    app_version: typeof i.app_version === "string" ? i.app_version : undefined,
    awaiting_fix: i.awaiting_fix === true ? true : undefined,
    server: i.server && typeof i.server === "object" ? i.server : undefined,
    refusal: i.refusal && typeof i.refusal === "object" ? i.refusal : undefined,
    last_error: i.last_error && typeof i.last_error === "object" ? i.last_error : undefined,
  };
}

/** Reads a stored queue. `bad` is true when anything in it could not be understood. */
function parseStore(raw: string): { items: Item[]; bad: boolean; rev: string | null } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { items: [], bad: true, rev: null };
  }
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : null;
  if (!list) return { items: [], bad: true, rev: null };
  const rev = !Array.isArray(data) && typeof (data as { rev?: unknown }).rev === "string" ? (data as { rev: string }).rev : null;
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
  return { items, bad, rev };
}

type Stored = { items: Item[]; bad: boolean; rev: string | null; clear: boolean };

/** Reads the stored queue, sealed or written in clear by an earlier build (or by the web build).
    `bad` also when it is sealed and does not open: the key is gone, or the value was damaged or moved.
    `clear` when it must be sealed by the next write.
    Throws VaultUnavailable when the key cannot be read right now: the stored queue must then be left as it is. */
async function readStore(raw: string): Promise<Stored> {
  if (!isSealed(raw)) return { ...parseStore(raw), clear: vaultEnabled() };
  let text: string;
  try {
    text = await open(OUTBOX_KEY, raw);
  } catch (e) {
    if (e instanceof VaultOpenError) return { items: [], bad: true, rev: null, clear: false };
    throw e;
  }
  return { ...parseStore(text), clear: false };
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

/** What is written for a copy kept aside: a sealed queue as it is (it only opens with the key and the name it was
    written under, `OUTBOX_KEY`); a clear one sealed under the copy's own name, or as it is while there is no key. */
async function asideBody(name: string, raw: string): Promise<string> {
  if (isSealed(raw)) return raw;
  try {
    return await seal(name, raw);
  } catch {
    return raw;
  }
}

/** Keeps a copy of a queue we could not fully read, so nothing is ever wiped. False when the copy could not be
    written: the stored queue must then not be written over. */
async function setAside(raw: string): Promise<boolean> {
  storageProblem = "corrupt";
  const name = `${OUTBOX_CORRUPT_PREFIX}${Date.now()}`;
  const body = await asideBody(name, raw);
  try {
    await timed(AsyncStorage.setItem(name, body));
    return true;
  } catch {
    /* punches come first: free the copies of screens' data, then try once more */
  }
  try {
    await dropCache();
    await timed(AsyncStorage.setItem(name, body));
    return true;
  } catch {
    return false; // storage is failing as a whole; the problem is shown to the employee
  }
}

/** Copies kept aside by earlier builds were written in clear: seal them. */
async function sealAsides() {
  if (!vaultEnabled()) return;
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(OUTBOX_CORRUPT_PREFIX));
    if (!keys.length) return;
    for (const [k, raw] of await AsyncStorage.multiGet(keys)) {
      if (raw == null || isSealed(raw)) continue;
      const body = await asideBody(k, raw);
      if (body !== raw) await timed(AsyncStorage.setItem(k, body));
    }
  } catch {
    /* they stay as they were */
  }
}

function merge(first: Item[], then: Item[]): Item[] {
  const ids = new Set(first.map((i) => i.client_id));
  return [...first, ...then.filter((i) => !ids.has(i.client_id))];
}

/** How far a punch has gone: a copy that has gone further wins when two tabs disagree. */
const progress = (i: Item) => (i.status === "sent" || i.status === "held" || i.status === "refused" ? 2 : i.status === "pending" ? 0 : 1);

/** Another tab's stored queue and ours, as one: every punch once, the copy that has gone further,
    without what this tab removed on purpose. */
function mergeForeign(theirs: Item[], mine: Item[]): Item[] {
  const byId = new Map(mine.map((i) => [i.client_id, i]));
  const out: Item[] = [];
  const seen = new Set<string>();
  for (const t of theirs) {
    if (removed.has(t.client_id)) continue;
    const m = byId.get(t.client_id);
    out.push(m && progress(m) >= progress(t) ? m : t);
    seen.add(t.client_id);
  }
  for (const m of mine) if (!seen.has(m.client_id)) out.push(m);
  return out;
}

type Locks = { request: <T>(name: string, fn: () => Promise<T>) => Promise<T> };
/** One tab at a time reads, merges and writes (Web Locks; without them the re-read just before the write is the guard). */
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const locks = crossTab ? (globalThis as { navigator?: { locks?: Locks } }).navigator?.locks : undefined;
  return locks?.request ? locks.request("waqti.outbox", fn) : fn();
}

/** One write of the whole queue, with a time limit. If the storage answers after we gave up on it, that late
    write may have put an older state on top of a newer one: the current state is written again. */
async function put(): Promise<void> {
  const rev = `${writer}.${++revSeq}`;
  const text = JSON.stringify({ v: 2, rev, items: all });
  let body = text;
  try {
    body = await seal(OUTBOX_KEY, text);
  } catch {
    // No key can be had (the Keystore does not answer or cannot keep one). Punches come first: the queue is written
    // in clear, as earlier builds did, and sealed by the first write of a start where the key is there.
    // A sealed queue that could not be read is not written over: `write` stops before coming here.
  }
  await timed(AsyncStorage.setItem(OUTBOX_KEY, body), undefined, () => void commit(all));
  lastRev = rev;
}

async function write(): Promise<void> {
  if (unread || crossTab) {
    // The queue could not be read at start, or another tab may have written: read it now so this write erases nothing.
    const raw = await timed(AsyncStorage.getItem(OUTBOX_KEY));
    if (raw != null) {
      // Throws while the key cannot be read: the write fails and the stored queue stays as it is.
      const old = await readStore(raw);
      if (unread) {
        if (old.bad && !(await setAside(raw))) throw new Error("no copy could be kept of the stored queue");
        all = merge(old.items, all);
      } else if (old.rev !== lastRev) all = mergeForeign(old.items, all);
    }
    unread = false;
  }
  try {
    await put();
  } catch {
    // Punches come first: free the copies of screens' data, then try once more.
    await dropCache();
    await put();
  }
}

/** Applies a new state in memory at once and writes it. Resolves true once it is on the phone's storage. */
function commit(next: Item[]): Promise<boolean> {
  if (next !== all) {
    const keep = new Set(next.map((i) => i.client_id));
    for (const i of all) if (!keep.has(i.client_id)) removed.add(i.client_id);
    for (const i of next) removed.delete(i.client_id);
  }
  all = next;
  refresh();
  const p = writes.then(async () => {
    try {
      await exclusive(write);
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
    raw = await timed(AsyncStorage.getItem(OUTBOX_KEY));
  } catch {
    unread = true;
    storageProblem = "read";
  }
  let stored: Item[] = [];
  let dirty = false;
  let s: Stored | null = null;
  if (raw != null) {
    try {
      s = await readStore(raw);
    } catch {
      // The key cannot be read right now: nothing is known of the stored queue. It is read again, and merged,
      // before the first write.
      unread = true;
      storageProblem = "read";
    }
  }
  if (s) {
    if (s.bad) {
      // Without a copy the stored queue is not written over: the write that follows tries the copy again first.
      if (!(await setAside(raw as string))) unread = true;
      dirty = true;
    }
    // Written in clear by an earlier build: the write that follows seals it. Killed before that write, the clear
    // queue is still there and the next start does the same.
    if (s.clear) dirty = true;
    stored = s.items;
    lastRev = s.rev;
  } else if (raw == null && !unread) {
    let old: string | null = null;
    try {
      old = await AsyncStorage.getItem(OUTBOX_KEY_V1);
    } catch {
      /* nothing to migrate that we can read */
    }
    if (old != null) {
      const m = parseV1(old);
      if (m.bad) await setAside(old);
      stored = m.items;
      dirty = true;
    }
  }
  // A punch that was still waiting for its position when the app stopped leaves without it.
  if (stored.some((i) => i.awaiting_fix)) {
    stored = stored.map((i) => (i.awaiting_fix ? { ...i, awaiting_fix: undefined } : i));
    dirty = true;
  }
  const kept = stored.filter((i) => !expired(i));
  if (kept.length !== stored.length) dirty = true;
  // Punches saved while this load was running come after the stored ones.
  const next = merge(kept, all);
  loaded = true;
  if (dirty || next.length !== kept.length) {
    const ok = await commit(next);
    if (ok) await AsyncStorage.removeItem(OUTBOX_KEY_V1).catch(() => undefined);
  } else {
    all = next;
    refresh();
  }
  void sealAsides();
}

function expired(i: Item) {
  const age = Date.now() - Date.parse(i.server?.at ?? i.occurred_at);
  return (i.status === "sent" && age > SENT_KEEP_MS) || (i.status === "held" && age > HELD_KEEP_MS);
}

export function loadOutbox(): Promise<void> {
  return (loading ??= doLoad());
}

/** Web: another tab wrote the queue. Take what it has that we do not, and what has gone further there. */
async function adopt() {
  if (!loaded) return;
  await writes;
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    if (raw == null) return;
    const s = await readStore(raw);
    if (s.rev === lastRev) return;
    lastRev = s.rev;
    all = mergeForeign(s.items, all);
    refresh();
  } catch {
    /* the next write re-reads anyway */
  }
}

// ---------- writing punches ----------

/** Saves a punch on the phone. Resolves once it is stored (`durable` false if the phone's storage refused the write:
    the punch is then only in memory, and the screen must say so). Does not need the network. */
export async function enqueue(p: NewPunch, opts: { awaitingFix?: boolean } = {}): Promise<{ item: Item; durable: boolean }> {
  if (!CLIENT_ID_RE.test(p.client_id)) throw new Error("invalid client_id");
  if (!p.scope || p.scope === LEGACY_SCOPE) throw new Error("a punch needs the scope of its account");
  if (!DIRECTIONS.includes(p.direction)) throw new Error("invalid direction");
  if (Number.isNaN(Date.parse(p.occurred_at))) throw new Error("invalid occurred_at");
  // Read now, before anything is awaited: this is the moment of the tap.
  const up = typeof p.mono_ms === "number" && p.boot_id ? { ms: p.mono_ms, boot: p.boot_id } : uptimeNow();
  const wall = Date.now();
  await loadOutbox();
  const existing = all.find((i) => i.client_id === p.client_id);
  if (existing) return { item: existing, durable: true };
  const item: Item = {
    ...p,
    device_at: p.device_at ?? p.occurred_at,
    clock_offset_ms: p.clock_offset_ms ?? 0,
    mono_ms: up?.ms,
    boot_id: up?.boot,
    awaiting_fix: opts.awaitingFix || undefined,
    status: "pending",
    attempts: 0,
  };
  fresh.set(item.client_id, { wall, up });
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

/** The screen has told the employee "saved on the phone, it will be sent": from now on this punch is a queued one.
    If its live send is still waiting for an answer, the wait ends here; the retry asks the server what became of it. */
export function toldSaved(client_id: string) {
  fresh.delete(client_id);
  if (sendingId === client_id && giveUpLive) giveUpLive();
}

/** Removes a punch the employee has read about: refused, or awaiting the manager (it stays on the server).
    A punch that is not on the server yet can never be removed. */
export async function dismiss(client_id: string) {
  await commit(all.filter((i) => i.client_id !== client_id || isUnsent(i)));
}

/** Forgets punches the phone no longer needs to show: confirmed ones that the server's own list now contains
    (by client_id or server id), and held ones whose correction request has been decided (by client_id). */
export function confirmSeen(ids: Iterable<string>) {
  const seen = ids instanceof Set ? (ids as Set<string>) : new Set(ids);
  const done = (i: Item) =>
    (i.status === "sent" && (seen.has(i.client_id) || (i.server?.id !== undefined && seen.has(i.server.id)))) || (i.status === "held" && seen.has(i.client_id));
  if (!all.some(done)) return;
  void commit(all.filter((i) => !done(i)));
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

function clearBlockedTimer() {
  if (blockedTimer) clearTimeout(blockedTimer);
  blockedTimer = null;
}

function scheduleBlocked(act: Active) {
  clearBlockedTimer();
  if (active !== act || !all.some((i) => i.scope === act.scope && retriable(i))) return;
  blockedTimer = setTimeout(() => {
    blockedTimer = null;
    retryBlocked = true;
    void flush();
  }, BLOCKED_RETRY_MS);
}

function serverInfo(res: unknown): NonNullable<Item["server"]> {
  const r = (res && typeof res === "object" ? res : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    id: str(r.id),
    occurred_at: str(r.occurred_at),
    local_date: str(r.local_date),
    local_min: typeof r.local_min === "number" ? r.local_min : undefined,
    received_at: str(r.received_at),
    flags: Array.isArray(r.flags) ? r.flags.filter((f): f is string => typeof f === "string") : undefined,
    replayed: r.replayed === true || undefined,
    merged: typeof r.merged_into === "string" || undefined,
    voided: typeof r.voided_at === "string" || undefined,
    fix_request_id: str(r.fix_request_id),
    at: new Date().toISOString(),
  };
}

/** Whether the employee is still in front of the answer of this punch (see the top of this file). */
function isLive(q: Item): boolean {
  const f = fresh.get(q.client_id);
  if (!f || q.attempts > 0) return false;
  // Something older of this account is still on the phone: the server does not know the whole story yet,
  // so it must not judge this punch's place in the sequence.
  if (all.some((i) => i !== q && i.scope === q.scope && isUnsent(i) && all.indexOf(i) < all.indexOf(q))) return false;
  const now = uptimeNow();
  const age = f.up && now && now.boot === f.up.boot ? now.ms - f.up.ms : Math.abs(Date.now() - f.wall);
  return age >= 0 && age <= LIVE_WINDOW_MS;
}

type Outcome = "sent" | "refused" | "needs_login" | "blocked" | "failed";

/** One attempt for one punch, and what it changes in the queue. */
async function attempt(act: Active, q: Item, live: boolean): Promise<Outcome> {
  sendingId = q.client_id;
  refresh();
  let res: unknown;
  let err: unknown;
  let ok = false;
  try {
    fresh.delete(q.client_id); // one live attempt, ever
    const d = withDeadline(act.send(q, { queued: !live }), live ? LIVE_DEADLINE_MS : SEND_DEADLINE_MS);
    giveUpLive = live ? d.giveUp : null;
    res = await d.promise;
    ok = true;
  } catch (e) {
    err = e;
  }
  giveUpLive = null;
  sendingId = null;
  const at = new Date().toISOString();
  const id = q.client_id;
  const attempts = q.attempts + 1;

  if (ok && isAck(res, q)) {
    const server = serverInfo(res);
    // Kept by the server without being counted, a correction request filed: the manager decides.
    const status: ItemStatus = server.voided && server.fix_request_id ? "held" : "sent";
    await commit(patch(id, (i) => ({ ...i, status, attempts, stuck: undefined, awaiting_fix: undefined, last_error: undefined, blocked: undefined, server })));
    return "sent";
  }

  let verdict: Verdict = ok ? "stuck" : classify(err);
  // A brand-new member's very first requests can be answered 403 "forbidden" while the server
  // finishes linking the account: ask twice more before believing it.
  if (verdict === "refused" && err instanceof ApiError && err.status === 403 && err.code === "forbidden" && q.attempts < 2) verdict = "retry";

  if (verdict === "refused") {
    const e = err as ApiError;
    await commit(patch(id, (i) => ({ ...i, status: "refused", attempts, stuck: undefined, last_error: undefined, blocked: undefined, refusal: { status: e.status, code: e.code, details: e.details, at } })));
    const now = all.find((i) => i.client_id === id);
    if (now) refusedListeners.forEach((l) => l(now));
    return "refused";
  }
  if (verdict === "needs_login") {
    await commit(patch(id, (i) => ({ ...i, status: "needs_login", attempts, last_error: undefined, blocked: undefined })));
    return "needs_login";
  }
  const status = err instanceof ApiError ? err.status : undefined;
  const answered = ok || err instanceof ApiError; // something answered, but not usably
  const kind: NonNullable<Item["last_error"]>["kind"] = ok ? "answer" : err instanceof ApiError ? "server" : err instanceof DeadlineError || (err as { name?: string } | null)?.name === "AbortError" ? "timeout" : "network";
  const stuck = answered ? (q.stuck ?? 0) + 1 : q.stuck;
  const limit = verdict === "stuck" ? STUCK_LIMIT : SERVER_STUCK_LIMIT;
  if (q.status === "blocked" || (answered && (stuck ?? 0) >= limit)) {
    // Set aside (or still set aside): shown to the employee, tried again later, no longer in the way.
    const reason = ok ? "answer" : verdict === "stuck" ? "http" : answered ? "server" : (q.blocked?.reason ?? "http");
    await commit(patch(id, (i) => ({ ...i, status: "blocked", attempts, stuck, last_error: { kind, status, at }, blocked: { reason, status: status ?? i.blocked?.status, at: i.blocked?.at ?? at } })));
    return "blocked";
  }
  await commit(patch(id, (i) => ({ ...i, attempts, stuck, last_error: { kind, status, at } })));
  return "failed";
}

async function pass() {
  await loadOutbox();
  const act = active;
  if (!act) return;
  clearRetry();
  const mine = (i: Item) => i.scope === act.scope;
  if (manual) {
    manual = false;
    retryBlocked = true;
    // An explicit "sync now" tries again the punches that were waiting for a sign-in.
    if (all.some((i) => mine(i) && i.status === "needs_login")) await commit(all.map((i) => (mine(i) && i.status === "needs_login" ? { ...i, status: "pending" as const } : i)));
  }
  let sent = 0;
  let stopped = false;
  for (;;) {
    // Saved first: never send a punch whose write to the phone's storage is still in progress.
    await writes;
    if (active !== act) return;
    const q = all.find((i) => mine(i) && isQueued(i));
    if (!q) break;
    if (q.status === "needs_login" || q.awaiting_fix) {
      stopped = true;
      break;
    }
    const out = await attempt(act, q, isLive(q));
    if (out === "sent") sent++;
    else if (out === "needs_login") {
      stopped = true;
      break;
    } else if (out === "failed") {
      const now = all.find((i) => i.client_id === q.client_id);
      // Order matters: nothing overtakes the punch that could not be sent.
      if (active === act) scheduleRetry(backoffMs(now?.attempts ?? 1));
      stopped = true;
      break;
    }
    // refused, blocked: the punch is out of the way, the next one goes.
  }
  // Blocked punches: once more when there is a reason to hope (asked for, or a punch just got through).
  if (!stopped && active === act && (retryBlocked || sent > 0)) {
    retryBlocked = false;
    for (const b of all.filter((i) => mine(i) && retriable(i))) {
      await writes;
      if (active !== act) return;
      const cur = all.find((i) => i.client_id === b.client_id);
      if (!cur || !retriable(cur)) continue;
      const out = await attempt(act, cur, false);
      if (out === "sent") sent++;
      else if (out === "needs_login") break;
    }
  }
  if (active === act) scheduleBlocked(act);
  if (all.some(expired)) await commit(all.filter((i) => !expired(i)));
  if (sent) sentListeners.forEach((l) => l(sent));
}

/** Sends what can be sent. Calls made while a pass is running are not lost: one more pass follows.
    `manual` (the "sync now" button) also retries punches that were waiting for a sign-in, and blocked ones. */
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
    if (!net.online) return;
    retryBlocked = true;
    void flush();
  });
  AppState.addEventListener("change", (s) => {
    if (s === "active") void flush();
  });
  const w = globalThis as { addEventListener?: (type: string, l: (e: { key?: string | null }) => void) => void };
  if (crossTab && typeof w.addEventListener === "function") {
    w.addEventListener("storage", (e) => {
      if (e.key === OUTBOX_KEY || e.key == null) void adopt();
    });
  }
}

export type ActivateOptions = {
  /** Scopes written by earlier builds that are this same account (see `legacyScopeMatcher` in state/client). */
  alias?: (scope: string) => boolean;
  /** Whether punches of the very first format (no scope at all) may be taken by this account. Never for the demo. */
  claimLegacy?: boolean;
};

/** Opens the outbox for the signed-in account. Only punches of `scope` are sent, with `send`.
    Returns the function that closes it (sign-out, or another account). */
export function activate(scope: string, send: Sender, opts: ActivateOptions = {}): () => void {
  const mine: Active = { scope, send };
  active = mine;
  clearRetry();
  clearBlockedTimer();
  ensureTriggers();
  refresh();
  void loadOutbox().then(async () => {
    if (active !== mine) return;
    // Punches stored under an older name of this same account are brought under its name of today.
    // v1 had one queue and emptied it at sign-out, so what it left belongs to the account signed in now.
    const renamed = (i: Item) => i.scope !== scope && ((opts.claimLegacy === true && i.scope === LEGACY_SCOPE) || (i.scope !== LEGACY_SCOPE && opts.alias?.(i.scope) === true));
    // A fresh sign-in is also the moment to retry punches that were waiting for one.
    const waiting = (i: Item) => i.scope === scope && i.status === "needs_login";
    if (all.some((i) => renamed(i) || waiting(i)))
      await commit(
        all.map((i) => {
          if (renamed(i)) return { ...i, scope, scope_was: i.scope, status: i.status === "needs_login" ? ("pending" as const) : i.status };
          return waiting(i) ? { ...i, status: "pending" as const } : i;
        }),
      );
    else refresh();
    if (active !== mine) return;
    retryBlocked = true;
    void flush();
  });
  return () => {
    if (active !== mine) return;
    deactivate();
  };
}

/** Closes the outbox whoever opened it (first step of a sign-out or of a change of account). Nothing is deleted. */
export function deactivate() {
  active = null;
  clearRetry();
  clearBlockedTimer();
  refresh();
}

/** The session of `scope` works (the server just accepted its token): punches that were waiting for a sign-in can go. */
export function authOk(scope: string) {
  if (active?.scope !== scope || !all.some((i) => i.scope === scope && i.status === "needs_login")) return;
  void commit(all.map((i) => (i.scope === scope && i.status === "needs_login" ? { ...i, status: "pending" as const } : i))).then(() => flush());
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

/** Counts the punches of a scope that are not on the server yet (used before sign-out). */
export async function unsentFor(scope: string): Promise<number> {
  await loadOutbox();
  return all.filter((i) => i.scope === scope && isUnsent(i)).length;
}

/** Tests only: forget everything in memory, as a killed app would. Storage is left as it is. */
export function __resetOutboxForTests(opts: { crossTab?: boolean } = {}) {
  all = [];
  loading = null;
  loaded = false;
  unread = false;
  storageProblem = null;
  writes = Promise.resolve();
  lastRev = null;
  removed.clear();
  crossTab = opts.crossTab ?? Platform.OS === "web";
  active = null;
  running = null;
  runSeq++;
  rerun = false;
  manual = false;
  retryBlocked = false;
  sendingId = null;
  giveUpLive = null;
  clearRetry();
  clearBlockedTimer();
  fixTimers.forEach((t) => clearTimeout(t));
  fixTimers.clear();
  fresh.clear();
  sentListeners.clear();
  refusedListeners.clear();
  view = compute();
}

/** Tests only: what another tab would do after its own write. */
export const __adoptForTests = adopt;
