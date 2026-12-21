# Offline mode — design (Waqti employee app)

> **Superseded where it differs from the shipped contract.** This was the design written before the implementation. What the app does is in `docs/OFFLINE-SYNC.md`, and the server's rules are in `workforce-management/services/core-api/src/modules/clocking.rs` (PR 24 + PR 26); those two win. The main differences:
>
> | This document | As shipped |
> |---|---|
> | SQLite + SQLCipher store (`openStore`, tables, `seq`) | AsyncStorage, one JSON key `waqti.outbox.v2`, rewritten whole, sealed with a per-install key (OFFLINE-SYNC.md, "Encryption at rest") |
> | Outbox states `pending / sent / rejected`, "Réessayer", "Ignorer" | `pending / needs_login / blocked / sent / held / refused` (see OFFLINE-SYNC.md) |
> | A late or wrongly-timed punch is stored with the receive time and flagged | It is stored **voided** with a correction request for the manager (`voided_at` + `fix_request_id`): the app shows "À valider par votre responsable" and does not count it |
> | `time.punch_rejections` on the server | Not built; a refusal is a 4xx with the error envelope, kept on the phone until dismissed |
> | Leave and correction requests queued offline | Online only: the server has no idempotency key for them |
> | A pending row is retried for ever, strict FIFO | Still true for network failures. A punch answered again and again with something that is not Waqti's, or with 5xx, is set aside as `blocked` (visible, retried by itself) so the others can go |
> | How the stored token is tied to its account: not specified | The server is asked first (token in memory); token and owner scope are then stored as one record, and only that scope can use it |
> | "Online" from NetInfo | "Online" = the configured server answers; NetInfo is a hint |

Status: **earlier design, superseded in part (see above)**. 2026-12-20. Implementers: one backend engineer (`workforce-management`), one app engineer (`waqti-employee-app`). The shared contract is §5; everything else in each workstream is free to change as long as §5 and the invariants hold.

## 0. Invariants and what the code does today

**Invariants** (every decision below serves one of them):

- **I1 Never lose a punch.** Once the employee sees "enregistré", the punch is on disk and stays there until the server has confirmed it, or the employee has seen a refusal and acted on it.
- **I2 Never duplicate a punch.** Any request may be sent twice; the server stores it once.
- **I3 The phone never rewrites history silently.** The server keeps its own receive time, the phone's raw times, and flags; a manager can always see that a punch arrived late and how its time was established.
- **I4 The clock screen is correct with no server**, from what the phone knows.

**Findings in today's code** (verified, all must be fixed by this work):

| # | Where | Problem |
|---|---|---|
| F1 | `src/state/session.tsx` `signOut` → `clearOutbox()`; `makeClient` calls `onUnauthorized` on any 401, which triggers `signOut` | An expired session **deletes unsent punches** without warning. Breaks I1. |
| F2 | `src/offline/outbox.ts` `isNetworkError` | Every 4xx is final. A 401 (expired JWT) marks the punch `failed`. 408/429 are not retried. |
| F3 | `services/core-api/src/modules/time.rs` `mobile_punch` | Uses `Utc::now()` and ignores `occurred_at`/`client_id` (struct `MobilePunch` has only `direction`, `latitude`, `longitude`; serde drops unknown fields). A queued punch is recorded **at sync time**: wrong time, silently. Breaks I3. |
| F4 | same | A retry after a lost response is only caught by the "same direction within 60 s" rule. A replay later than 60 s gives `409 already_clocked_in` (punch looks refused although stored) or a second punch. Breaks I2. |
| F5 | `src/app/(tabs)/clock.tsx` `punch()` | Sends first, queues only on failure; `fetch` in `vendor/api-client/index.ts` has no timeout, so on a half-dead network the button spins and nothing is saved. If the app is killed meanwhile the punch is lost. |
| F6 | `outbox.ts` | One JSON array in AsyncStorage rewritten on each change; `JSON.parse` of a damaged value throws in `loadOutbox` and the queue never loads again. Key `waqti.outbox.v1` is not scoped to a user. |
| F7 | `src/state/resource.ts` | Already persists to AsyncStorage (`waqti.cache.<key>`, so it is not memory-only), but plaintext, unscoped, never expires, and no screen shows `updatedAt`. Planning/hours show an error only when there is no data; nothing says the data is old. |
| F8 | `mobile_punch` | Does not call `ensure_week_open` (harmless with `now()`, required once a past time is accepted) and does not check `org.employees.status`. |
| F9 | `src/api/errors.ts` `KNOWN` | No text for `already_clocked_in`, `already_on_break`, `week_locked` (all returned by `time.rs`). |

`docs/BACKEND-CHANGES.md` item 1 is superseded by §5 of this document.

## 1. Scope per feature

### 1.1 Reads

All reads go through one persistent cache (§2). Rule for every screen: **show the cached copy immediately, refresh in the background when online, and when the copy shown was not refreshed in this foreground session show a stale line**: `Hors ligne · données du 19 déc. à 14:32` (AR equivalent), from `updatedAt`. No data and offline → empty state "Pas encore de données sur ce téléphone. Connectez-vous à Internet une fois pour les charger." Never a red error for being offline.

| Data (resource key) | Fresh for | Kept on phone | Prefetch (sign-in + each foreground, when online) | Offline display |
|---|---|---|---|---|
| `me` + tenant (`clock_mode`, features, geofence, §5.4) | 5 min | until sign-out | yes | used silently; clock mode from cache |
| Timesheet `week:<monday>` | 60 s | current + 5 previous weeks | current and previous week | stale line; pending local punches merged in (§3.4) |
| Planning `plan:<from>`, `clock:shifts:<day>` | 5 min | from −1 week to +2 weeks | this week and next week | stale line. Most valuable offline read. |
| Leave types, balances, requests | 5 min | until sign-out | yes | stale line; balance labelled "solde au <date>" |
| Team absences `leave:team:<day>` | 15 min | 7 days | no | stale line |
| Fix requests `fixes` | 60 s | until sign-out | yes | stale line + queued local requests on top |
| Notifications | 60 s | last 50 | yes | stale line; unread badge from cache |
| Profile | — | from `me` | — | fully available; sign-out see §4.7 |

Entries older than 35 days are deleted at start-up. A 401/403 never clears the cache (only sign-out does).

### 1.2 Writes

| Action | Offline | Why |
|---|---|---|
| Punch in / out / break | **Queued** (always written to the outbox first, even online) | Core need. Server contract §5.1 makes it idempotent and time-safe. |
| Fix request ("Signaler un oubli") | **Queued** | It is the recovery path for a refused offline punch, so it must work on the same bad network. Small, self-contained, validated again by a manager. |
| Leave request | **Queued** | Not time-critical, but the worker fills the form where there is no signal. A refusal (overlap, balance) comes back as an item to settle. It is a request, never an approval, so a late refusal is safe. |
| Withdraw leave / cancel fix request **already on the server** | **Blocked**: "Connexion requise pour annuler cette demande." | Acts on server state that may have changed (already approved). Rare. |
| Cancel an item **still in the local queue** | Allowed (deletes the local row; for a punch: not allowed, see §4.6) | Nothing was sent. |
| Mark notifications read | Not queued; skipped offline, done at next online visit | Cosmetic and already idempotent. |
| Language, theme | Local | — |
| Sign-in, change server | **Blocked** | Needs the server. |

Queuing of all three kinds requires the server capability `features.offline_sync >= 1` (§5.4), read from the cached `me`. **With an older server the app does not queue anything**: the punch control is disabled offline with "Connexion requise pour pointer", because an old server would record the sync time as the punch time (F3). This is deliberate: a missing punch that the employee knows about is better than a wrong one nobody notices.

## 2. Persistence on the phone

### 2.1 Storage choice

**expo-sqlite (`~58.0.19`, the version pinned in `node_modules/expo/bundledNativeModules.json`; not installed yet) with SQLCipher**, one database file `waqti.db`, for both the outbox and the read cache. Also add `expo-crypto` (`~58.0.9`).

| Option | Verdict |
|---|---|
| AsyncStorage (today) | No transactions across keys, whole-array rewrite, Android limits (6 MB total by default, ~2 MB per value), plaintext. Not acceptable for payroll evidence (F6). Kept only for UI preferences (language) and the demo dataset. |
| **expo-sqlite + SQLCipher** | ACID transactions, WAL journal survives kill/reboot, row-level updates, encryption at rest with one config flag. The plugin option `useSQLCipher` exists in expo-sqlite 58 (`plugin/src/withSQLite.ts`, checked in the published package). Chosen. |
| expo-secure-store for the queue | Value size limits (~2 KB on some Android versions), slow, not a database. Used only for keys/tokens. |
| MMKV / WatermelonDB / Realm | New third-party native modules; the security memo (`docs/team/security.md` §9) asks to stay on Expo-vetted modules. |

`app.config.ts` plugins: add `["expo-sqlite", { useSQLCipher: true }]`.

### 2.2 Schema (device)

```sql
PRAGMA journal_mode = WAL;  PRAGMA synchronous = FULL;   -- FULL: a committed punch survives power loss
create table meta  (k text primary key, v text not null);  -- schema_version, flush lease, last server time
create table outbox (
  seq          integer primary key autoincrement,   -- FIFO order
  client_id    text not null unique,                -- UUID v7, also the server idempotency key
  scope        text not null,                       -- "<server origin>|<tenant_id>|<user_id>"
  lane         text not null check (lane in ('punch','request')),
  kind         text not null check (kind in ('punch','fix_request','leave_request')),
  payload      text not null,                       -- JSON request body, immutable after insert
  wall_ms      integer not null,                    -- Date.now() at capture
  mono_ms      integer,                             -- sleep-inclusive monotonic clock at capture (§3.2), null if unavailable
  boot_id      text,                                -- boot session id at capture
  status       text not null check (status in ('pending','sent','rejected')),
  attempts     integer not null default 0,
  next_try_ms  integer not null default 0,
  last_error   text,                                -- last transient error (for support)
  reject_code  text, reject_details text,           -- final server refusal
  server_id    text, result text,                   -- server row id and response JSON once sent
  updated_ms   integer not null
);
create index outbox_scope on outbox (scope, lane, status, seq);
create table cache (scope text not null, key text not null, data text not null, at_ms integer not null, primary key (scope, key));
```

### 2.3 Rules

- **Atomicity / crash safety.** `enqueue` is one `INSERT` in a transaction and resolves only after commit; the UI shows "enregistré" only after it resolves. A status change is one `UPDATE`. A kill at any point leaves either the row before or after, never half. A row leaves `pending` only on a server answer.
- **Rows are deleted** only: (a) `sent` punches once a later timesheet fetch contains `server_id` (or after 7 days); (b) `sent` requests once the list fetch contains them; (c) `rejected` rows when the employee dismisses them or turns them into a fix request (§4.6); (d) demo scope on demo reset. Never on sign-out, never on 401.
- **Scoping.** Every row carries `scope`. All queries filter on the current scope. The cache for a scope is deleted at sign-out; the outbox is not (§4.7).
- **Size.** A punch row is < 600 bytes. Soft limit 500 pending rows per scope (months of punches); above it punching still works and a banner asks to connect. Cache: one row per resource key, largest is a week sheet (~10 KB); total stays well under 2 MB.
- **Corruption.** If the database cannot be opened (damaged file, key missing): rename it to `waqti.broken-<ts>.db` (kept, never deleted automatically), create a fresh one, and show a blocking notice "Des données locales n'ont pas pu être lues. Si vous aviez des pointages non envoyés, signalez-les à votre responsable." Log a breadcrumb. This is the only path where local punches can become unreadable; it must be visible.
- **Migration.** On first start with the new code, import any `waqti.outbox.v1` items from AsyncStorage as `pending` rows of the current scope (testers of the preview APK may have some), then remove the key. Remove all `waqti.cache.*` keys.
- **Web build** (previews only): no SQLCipher. A storage interface (`src/offline/store.ts`: `outbox` + `cache` operations) has two implementations: `sqliteStore` (native) and `memoryStore` backed by AsyncStorage (web, jest). All queue logic is written against the interface.

### 2.4 Encryption at rest (security view)

- SQLCipher key: 32 random bytes (`expo-crypto` `getRandomBytesAsync`), hex, stored in SecureStore under `waqti.dbkey` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (not `WHEN_UNLOCKED`, so a later background sync can open the queue while the phone is locked). The key never leaves the Keystore/Keychain entry and is not in backups (`allowBackup=false` already; `THIS_DEVICE_ONLY` on iOS).
- What this protects: positions, punch times, leave reasons and names against file extraction from a lost or rooted phone and against other apps. It does not protect against a rooted, unlocked phone with the app running; nothing on the client does.
- This closes two items of `docs/team/security.md` §2: "an offline punch queue … must be encrypted" and "nothing in AsyncStorage beyond UI preferences" (today `waqti.session.me` and the cache are plaintext there; `me` moves into the `cache` table).
- The session token keeps `WHEN_UNLOCKED_THIS_DEVICE_ONLY` in v1 (foreground sync only, §4.9).
- Tamper resistance is **not** a goal of local storage: a user with root can edit the queue before it is sent. The defences are on the server (§5.2) and, later, Play Integrity / App Attest (already planned in the security memo §5).

## 3. Punch semantics offline

### 3.1 Identity

`client_id` = **UUID v7** generated on the phone at capture (48-bit `Date.now()` + 74 random bits from `expo-crypto`; ~15 lines in `src/offline/uuid.ts`; replaces `newClientId()` whose `Math.random` output is not a UUID). Generated once, stored with the row, sent unchanged on every attempt. The server stores it in a `uuid` column.

### 3.2 Time: what the phone records and sends

The phone's wall clock can be wrong or changed on purpose. The phone therefore records three things at capture and the **server** derives the time of record (§5.2):

| Captured | Source | Sent as |
|---|---|---|
| Wall time | `Date.now()` | `occurred_at` (UTC ISO, ms) |
| Monotonic time including sleep + boot session id | new local Expo module `modules/waqti-clock` | not sent raw; used to compute `elapsed_ms` at send time |
| — at each send attempt — | `Date.now()` | `sent_at` |
| — at each send attempt — | `mono_now − mono_ms`, only if `boot_id` is unchanged | `elapsed_ms` (else omitted) |

Why a local module: the monotonic clock must keep counting while the phone sleeps and must not be settable by the user. `expo-device.getUptimeAsync()` is **not** usable: it returns `SystemClock.uptimeMillis()` on Android and `ProcessInfo.systemUptime` on iOS (checked in expo-device 58.0.5 sources), both of which stop during deep sleep. React Native's `performance.now()` has the same problem and resets with the process. `modules/waqti-clock` (Expo Modules API, autolinked by `expo prebuild`) exposes one synchronous function:

```ts
now(): { monoMs: number; bootId: string }
// Android: SystemClock.elapsedRealtime(); bootId = Settings.Global.BOOT_COUNT (API 24+, our minSdk)
// iOS:     clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) is not sleep-inclusive; use mach_continuous_time();
//          bootId = sysctl kern.bootsessionuuid
// web/jest: returns null → elapsed_ms is never sent
```

The implementer must confirm the exact native calls against the Android and Apple documentation and the Expo Modules API docs for SDK 58 (per `AGENTS.md`, not from memory); the requirement is "monotonic, counts during sleep, not user-settable, plus an id that changes at every boot".

iOS privacy manifest: the boot-time reason `35F9.1` is already declared in `app.config.ts`.

With `elapsed_ms` the server computes `received_at − elapsed_ms`, which does not depend on the phone's wall clock at all. Changing the phone's date between punch and sync has no effect. After a reboot (or on web) `elapsed_ms` is missing; the server then corrects the wall time by the skew it measures at send time and flags the punch `time_unverified`.

On-device hint only (no effect on what is sent): if `meta.last_server_time` (from the `server_time` of the last API answer, §5.4) and the wall clock disagree by more than 2 minutes, the clock screen shows "L'heure de votre téléphone semble incorrecte. Votre pointage sera vérifié par le serveur."

### 3.3 Position

Unchanged capture (`src/lib/location.ts`: foreground permission, 10 s timeout, last known position ≤ 5 min old as fallback); GPS works without data. `latitude`, `longitude`, `accuracy_m`, `mocked` are stored in the payload at capture and never re-read at sync. The geofence verdict is the server's, on the captured position. If the cached `me.clock.geofence` (§5.4) is set, the app computes the distance at capture and, when outside radius + accuracy, shows a **warning before confirming** ("Vous semblez être à 620 m du site. Ce pointage risque d'être refusé.") but does not block: the server decides. If position is unavailable and a geofence is set: same kind of warning ("Position indisponible…").

### 3.4 Local state machine

New pure module `src/offline/clockState.ts`, used by the clock screen, by the demo API (`src/api/demo.ts`), and tested against the same table as the server's `punch_state` + `check_direction` (`time.rs`):

- Input: timeline = cached server punches (current + previous week sheets) ∪ outbox rows of this scope with `kind='punch'` and status `pending` or `sent` (deduplicated on `server_id`). `rejected` rows are excluded.
- State = last event within 20 h: `in`/`break_end` → **in**; `break_start` → **break**; `out` or none → **out**; and an arrival older than 14 h counts as **out** for a new arrival (server `OPEN_PERIOD`).
- Allowed: out → `in`; in → `out`, `break_start`; break → `break_end`, `out`.
- `sent` rows stay in the timeline until the refreshed week sheet contains them, so the state never jumps back between "sent" and "refetched".
- **Stale-knowledge escape:** when the app is offline or the week sheet is stale, a secondary link under the main control, "Mon état affiché n'est pas le bon ?", lets the employee pick any of the four directions (e.g. they clocked in on the fingerprint clock in `both` mode, which the phone cannot know). The server validates it as of its time (§5.2).

The worked-time counter uses the same timeline. While offline it is labelled as an estimate only if a rejected row exists for today.

### 3.5 What the employee sees

- Punch saved, online, sent: toast "Entrée enregistrée", chip **Envoyé**.
- Punch saved, not yet sent: toast "Entrée enregistrée sur ce téléphone à 08:02. Elle sera envoyée dès que possible.", chip **En attente**. The time shown is the phone's; after sync the list shows the server's time of record (they differ only when the phone clock was wrong, and then the row shows "heure corrigée").
- Refused by the server: chip **Refusé** + reason + actions (§4.6).

## 4. Sync protocol

### 4.1 One path for every write

`clock.tsx` no longer calls `api.clock` directly. `punch()` = capture position → `outbox.enqueue(row)` (commit) → success feedback → `sync.kick()`. Online, the kick sends it within a second; the UI is identical online and offline except for the chip. Same for fix and leave requests (form closes with "Demande enregistrée, envoi en cours").

### 4.2 Ordering

Two lanes per scope, each **strict FIFO by `seq`**: `punch` first, then `request`. Lane rule: the head item is sent; the next item is sent only when the head is `sent` or `rejected`. A transient failure on the head stops the lane (head-of-line blocking is intended: an `out` must not overtake its `in`). Lanes are independent, so a stuck leave request never delays punches. One request in flight at a time across both lanes.

### 4.3 Classification of outcomes

| Outcome | Class | Effect |
|---|---|---|
| 2xx | delivered | row → `sent`, store `server_id` + response; next item |
| No response: network error, timeout (15 s, `AbortController`), TLS error | transient | `attempts++`, backoff, stop the lane |
| 500–599, 408, 425, 429 | transient | same; honour `Retry-After` if present |
| 401, or the token getter fails | **auth** (not counted as an attempt) | stop both lanes, run §4.5 |
| 409 / 422 with a known business code (table below) | final | row → `rejected` with code + details; **continue with the next item** |
| 400, 404, 403 `forbidden`, 413, any other 4xx | final | row → `rejected` with code `http_<status>`/server code; continue. Also reported as a client bug (Sentry breadcrumb): the app should never produce these. |
| 403 `self_service_disabled` | final for punches | row → `rejected`; refresh `me` |

Business codes for punches: `outside_geofence`, `position_required`, `already_clocked_in`, `already_on_break`, `not_clocked_in`, `not_on_break`, `week_locked`, `too_old`, `employee_inactive`, `client_id_reused`. For leave: `overlapping_request`, `insufficient_balance`, `bad_request` texts. For fixes: `already_requested`, `already_punched`.

Continuing after a final refusal is correct because each punch gets its own verdict from the server as of its own time; a refused `in` followed by an `out` gives two refusals, both visible, both convertible to fix requests.

### 4.4 Retry and backoff

Per lane: delay after the n-th consecutive transient failure = min(5 min, 2 s × 2ⁿ) ± 20 % jitter, stored in `next_try_ms` of the head row. A trigger (§4.8) of type reconnect, foreground or manual resets the delay to 0. **There is no maximum number of attempts and no expiry on the phone**: a pending row is retried forever. The server, not the phone, decides that a punch is too old.

### 4.5 Authentication during sync

`src/state/session.tsx` changes: `onUnauthorized` no longer signs out. New session state `auth: "ok" | "reauth_required"`.

1. JWT expired (normal after any offline period; it lives ≤ 15 min, memory only): `getToken` fetches a new one from `/api/auth/token` with the stored session token, then the request proceeds. A network error here is transient.
2. `/api/auth/token` answers 401 (Better Auth session expired after 30 days, or revoked), or core-api answers 401 right after a fresh JWT: set `reauth_required`. Sync pauses. Nothing is deleted. A full-width banner and the profile screen show "Session expirée. Reconnectez-vous pour envoyer vos N pointages." Sign-in for the **same server and user** resumes the queue. The app remains usable offline meanwhile (cached reads, new punches are still queued).
3. Dev provider (`AUTH_PROVIDER=dev`): the stored token is the JWT; a 401 goes straight to step 2.

### 4.6 Refused items and what the employee can do

Rejected rows are listed in a card "À régler" at the top of the clock screen (and counted on the tab icon), each with time, direction, plain reason (`src/api/errors.ts`, add all codes of §4.3 in FR/AR), and actions:

| Code | Primary action | Secondary |
|---|---|---|
| `outside_geofence`, `position_required`, direction codes, `too_old`, `self_service_disabled` | **"Demander une correction"**: opens the fix-request sheet prefilled with the local date, time and direction of the punch, reason prefilled "Pointage hors ligne refusé (<raison>)", editable. On submit the fix request is enqueued with `origin_client_id` = the punch's `client_id` (§5.3) and the rejected row is removed in the same transaction. | "Ignorer" (asks confirmation; removes the row) |
| `week_locked` | Same; the text adds "La semaine est déjà validée : votre responsable devra la rouvrir." | "Réessayer" after the manager reopened |
| `employee_inactive`, `http_403` | "Contactez votre responsable / RH" (no fix request possible) | "Ignorer" |
| `client_id_reused`, `http_4xx` | "Réessayer" + "Demander une correction" | — |

"Réessayer" sets the row back to `pending`; it keeps its `seq` and `client_id`, which is safe because the server is idempotent. A pending punch can never be edited or deleted by the employee (I3); only a rejected one can be dismissed. The server keeps its own record of every refusal (§5.2 `time.punch_rejections`), so "Ignorer" on the phone does not erase the evidence.

Banners (`src/app/(tabs)/_layout.tsx`), in priority order: reauth required → "N à régler" → offline with pending ("Hors ligne · N en attente d'envoi") → online with pending ("Envoi en cours · N") → offline → none. After 30 minutes of continuous transient failures while the phone reports being online: "Le serveur ne répond pas. Vos pointages sont en sécurité sur ce téléphone et seront envoyés automatiquement."

### 4.7 Sign-out and change of user

- **Sign-out with pending or rejected rows:** if online, flush first (max 10 s). If rows remain: dialog "N pointages ne sont pas encore envoyés. Ils resteront sur ce téléphone et seront envoyés quand vous vous reconnecterez **avec ce compte**." Buttons: **Rester connecté** (default) / **Se déconnecter quand même**. Sign-out then removes the token, the session, and the cache rows of the scope; **outbox rows stay**.
- **Same user signs in again** (same scope): the queue resumes.
- **Another user signs in on the same phone:** they see and send only rows of their own scope. Rows of other scopes are untouched, never sent with someone else's token. The welcome and connect screens show "Des pointages de a•••@exemple.tn attendent sur ce téléphone" so the owner knows to sign in again.
- Orphan rows older than 60 days are deleted at start-up (the server would refuse them as `too_old` long before; fix requests are limited to 62 days by `fixes.rs`).
- **Change server:** same as sign-out (scope contains the server origin).
- **Demo mode:** scope `demo|demo|demo-user`; leaving the demo deletes its rows (fake data). Nothing demo is ever sent to a real server because the scope differs.

### 4.8 Triggers and single flight

`sync.kick(reason)` is called on: enqueue; NetInfo offline→online (`src/offline/net.ts`); `AppState` → `active`; after sign-in / reauth; pull-to-refresh on any tab; a 30 s interval while the app is in the foreground **and** something is pending; the timer of `next_try_ms`.

Single flight, two layers:
1. In-process: one module-level promise; `kick` while a flush runs sets a `again` flag and returns the same promise; the loop re-reads the queue from the database before each item (never from a stale in-memory list).
2. Cross-context (a background task may run in another JS context): a lease row in `meta` (`flush_lease = {owner, until_ms}`), taken with a conditional `UPDATE` inside a transaction, 60 s TTL, renewed before each request, released at the end. A crashed holder expires.

If both layers failed, I2 still holds because of the server's idempotency; the lock only avoids wasted requests.

### 4.9 Background sync

**v1: foreground only**, stated in the UI ("Ouvrez l'application quand vous avez du réseau pour envoyer vos pointages" in the pending banner's detail). Reasons: `expo-background-task` (`~58.0.15`, WorkManager / BGTaskScheduler) runs at the OS's discretion, at best every 15 min on Android and unpredictably on iOS, and not at all on iOS when the user force-quits; and the iOS session token is `WHEN_UNLOCKED`, unreadable while locked. It can never be the guarantee, only a bonus.

**v1.1 (recommended, Android first):** register one `expo-background-task` with network constraint that runs the same `flush()` (lease layer 2 exists for this). iOS needs the session token moved to `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; that is a security decision to take then. Until push notifications exist (v1.1), there is no way to remind the employee from outside the app.

## 5. Server contract (workforce-management)

All changes are additive: the web app (`apps/app`, which calls the same endpoint with `{direction, latitude, longitude}`) keeps working unchanged.

### 5.1 `POST /v1/me/punches`

Request:

```json
{
  "direction": "in",                          // "in" | "out" | "break_start" | "break_end" (required when client_id is present)
  "latitude": 35.7643, "longitude": 10.8113,  // optional, as today
  "client_id": "0193e5a2-7c1b-7d3e-9a4f-2b6c8d0e1f23",   // UUID; presence switches on the rules of §5.2
  "occurred_at": "2026-12-21T07:02:11.512Z",  // phone wall clock at capture; required with client_id
  "sent_at": "2026-12-21T09:40:03.020Z",      // phone wall clock at this attempt; required with client_id
  "elapsed_ms": 9471508,                      // optional; monotonic ms between capture and this attempt
  "source": "app_offline",                    // "app" (sent right away) | "app_offline" (waited in the queue ≥ 60 s or ≥ 1 failed attempt)
  "accuracy_m": 18,                           // optional integer
  "mocked": false,                            // optional
  "app_version": "1.1.0 (42) android"         // optional, ≤ 40 chars
}
```

`source` in the request is the app's own statement and maps to the stored column `offline` (below); the stored `time.punches.source` stays `'mobile'` so existing consumers (`DayPunch.source`, labels, exports) are untouched.

Response `200` (first delivery **and** every replay): today's `PunchRow` plus

```json
{
  "id": "…", "occurred_at": "2026-12-21T07:02:11.512Z", "local_date": "2026-12-21", "local_min": 482,
  "direction": "in", "source": "mobile", "…": "…",
  "client_id": "0193e5a2-…",
  "received_at": "2026-12-21T09:40:03.911Z",
  "offline": true,
  "flags": ["time_unverified"],
  "replayed": false,
  "server_time": "2026-12-21T09:40:03.915Z"
}
```

Errors keep the existing envelope `{"error":{"code","message","details"}}` (`services/core-api/src/error.rs`). New codes: `422 too_old` (details `{max_age_h}`), `403 employee_inactive`, `409 client_id_reused`, `400 bad_request` for a malformed `client_id`/timestamps. Existing: `403 self_service_disabled`, `422 position_required`, `422 outside_geofence`, `409 already_clocked_in | already_on_break | not_clocked_in | not_on_break`, `409 week_locked`.

### 5.2 Server rules, in this order (requests with `client_id`)

Let `R` = server receive time (`Utc::now()` at handler entry).

1. **Auth/tenant** as today (`Ctx`), `own_employee()`.
2. **Take the employee row lock** (`select … for update`, already there) and **look up `client_id`** for `(tenant_id, employee_id)`:
   - found in `time.punches` with the same `direction` → return it, `200`, `replayed: true`. No other rule is evaluated (a replay succeeds even if the week was approved or the mode changed since).
   - found with a different `direction` → `409 client_id_reused`.
3. **Time of record `T`:**
   - `elapsed_ms` present and `0 ≤ elapsed_ms`: `T = R − elapsed_ms`. If `|occurred_at − T| > 120 s` add flag `clock_skew`.
   - else: `skew = R − sent_at`; `T = occurred_at + skew`; add flag `time_unverified`; if `|skew| > 120 s` add `clock_skew`.
   - if `T > R` then `T = R` and add `future_time` (possible only in the second branch).
   - `offline = (R − T > 120 s) or source == "app_offline"`.
   - if `R − T > MAX_OFFLINE_AGE` (**72 h**, constant in `defaults.rs`, exposed in §5.4) → `422 too_old`.
4. `clock_mode == "devices"` → `403 self_service_disabled` (as today, evaluated at `R`).
5. Employee `status`: `left` with `left_on <` local date of `T`, or `suspended` → `403 employee_inactive`.
6. **Geofence** on the request's position, as today. Flags (never a refusal): `mocked` if `mocked == true`; `low_accuracy` if `accuracy_m > 100`.
7. **Week lock:** `ensure_week_open(tx, tenant, emp, local_date(T))` → `409 week_locked`.
8. **Direction as of `T`:** last non-voided punch of the employee with `T − 20 h < occurred_at < T`; `punch_state(last, dir)` with `ago = T − last.occurred_at`; `check_direction`. (Same functions as today with `T` in place of `now`.) If a non-voided punch exists with `occurred_at > T`, add flag `out_of_order` (accepted: the time engine sorts by time and reports anomalies to the manager).
9. **Insert** with `occurred_at = T` (so `local_date`/`local_min` and every existing query use the time of record), `created_at = R`, and the new columns. The unique index of §5.5 is the last line of defence: on conflict, re-read and answer as in step 2.
10. Emit `punch.recorded` as today, adding `"offline"` and `"received_at"` to the payload; consumers must use `local_date`/`local_min` from the payload, never "now".

**Refusals from steps 3–8 are logged** in `time.punch_rejections` (code + full request body + `R`), in a separate statement after the transaction rolled back, `on conflict (tenant_id, employee_id, client_id) do update set code, received_at, attempts = attempts + 1`. Refusals are **not sticky**: a replay is evaluated again (so "Réessayer" works after a manager reopens a week).

Requests **without** `client_id` (web app, old phones): exactly today's behaviour (`T = R`, 60-second same-direction rule), plus steps 5 and 7.

Read side: `PunchRow` and `DayPunch` (timesheet) gain `offline: bool`, `flags: string[]`, `received_at`; the manager timesheet in `apps/app` shows them as chips ("Hors ligne · reçu à 10:40", "Heure non vérifiée", "Horloge du téléphone décalée", "Position simulée", "Position imprécise"). `time.rs` `PUNCH_COLS` and `packages/api-client/src/types.ts` are updated together.

### 5.3 Fix and leave requests

`POST /v1/me/fix-requests` and `POST /v1/leave-requests` accept an optional `"client_id": "<uuid>"`. Under the existing per-employee row lock: if a row with this `(tenant_id, employee_id, client_id)` exists, return it with `200` (whatever its status now); otherwise validate and insert as today. All existing validations and codes are unchanged. Fix requests also accept optional `"origin_client_id": "<uuid>"` (the refused punch), stored so the manager's fix list can show the refused punch's captured time, position and refusal code from `time.punch_rejections`.

### 5.4 `GET /v1/me` additions

```json
{
  "…": "existing fields",
  "server_time": "2026-12-21T09:40:03.915Z",
  "features": { "offline_sync": 1 },
  "clock": {
    "max_offline_age_h": 72,
    "skew_tolerance_s": 120,
    "geofence": { "latitude": 35.7643, "longitude": 10.8113, "radius_m": 150 }
  }
}
```

`clock` is null when the user has no employee; `geofence` is null when the employee's site has none. The app treats a missing `features.offline_sync` as 0.

### 5.5 Migration `crates/db/migrations/20261221000010_offline_sync.sql`

```sql
alter table time.punches
    add column client_id          uuid,
    add column device_occurred_at timestamptz,   -- raw phone wall clock at capture
    add column device_sent_at     timestamptz,   -- raw phone wall clock at delivery
    add column elapsed_ms         bigint,
    add column offline            boolean not null default false,
    add column accuracy_m         integer,
    add column mocked             boolean,
    add column flags              text[] not null default '{}',
    add column app_version        text;
-- created_at (existing, default now()) is the receive time and is exposed as received_at.
create unique index punches_client_id on time.punches (tenant_id, employee_id, client_id) where client_id is not null;

create table time.punch_rejections (
    id          uuid primary key default gen_random_uuid(),
    tenant_id   uuid not null references iam.tenants(id) on delete cascade,
    employee_id uuid not null references org.employees(id) on delete cascade,
    client_id   uuid not null,
    code        text not null,
    request     jsonb not null,
    attempts    integer not null default 1,
    received_at timestamptz not null default now(),
    unique (tenant_id, employee_id, client_id)
);

alter table time.fix_requests add column client_id uuid, add column origin_client_id uuid;
create unique index fix_requests_client_id on time.fix_requests (tenant_id, employee_id, client_id) where client_id is not null;
alter table absence.requests add column client_id uuid;
create unique index leave_requests_client_id on absence.requests (tenant_id, employee_id, client_id) where client_id is not null;
```

### 5.6 Batch endpoint

**Not now.** A worker produces 2–6 punches a day; a three-day backlog is under 20 small requests on one keep-alive connection. One request per item keeps per-item verdicts, ordering and replay trivial, and partial failure of a batch is exactly the complexity this design avoids. Revisit only if measurements show sync taking more than a few seconds on 2G.

## 6. Edge cases (test scenarios)

| # | Scenario | Expected |
|---|---|---|
| 1 | Airplane mode, punch in at 08:00, punch out at 12:00, network back at 12:30 | Both saved at once with "En attente"; state goes out → in → out locally. On reconnect both are sent in order; server stores 08:00 and 12:00 (±2 s), `offline: true`, no flags. Chips turn "Envoyé". |
| 2 | App killed (swipe) right after "enregistré", before any send | Row is on disk. Next launch sends it. One punch on the server. |
| 3 | App killed while the request is in flight; the server had stored it | Next launch replays the same `client_id` → `200 replayed: true`. One punch. |
| 4 | Response lost (timeout after the server committed), then retry after 10 min | Same as 3. Never `already_clocked_in`. |
| 5 | Phone rebooted between punch and sync | Row survives. `boot_id` changed → no `elapsed_ms` → server uses `occurred_at + skew`, flag `time_unverified`. |
| 6 | Employee sets the phone clock back 2 h, punches in, restores the clock, syncs (no reboot) | `elapsed_ms` gives the true time; stored time is correct; flag `clock_skew`; `device_occurred_at` keeps the false value for the manager. |
| 7 | Phone clock simply wrong by +25 min all day (never corrected) | With `elapsed_ms`: correct time, flag `clock_skew`. After a reboot: `skew` ≈ −25 min corrects it, flags `time_unverified`, `clock_skew`. The clock screen warned the employee (§3.2). |
| 8 | Clock set forward, punch, reboot, clock still forward at sync | `T = occurred_at + skew` is right if the error is constant; if the result is in the future it is clamped to `R` and flagged `future_time`. |
| 9 | Phone time zone changed (travel, manual) | No effect: all times are UTC instants; display uses the company's zone (`src/lib/time.ts`). |
| 10 | Night shift: in at 22:00 offline, out at 06:00 offline, sync at 07:00 | Local state stays "in" across midnight (20 h window). Server stores both; `work_day_of` attaches the 06:00 punch to the previous day's shift as today. |
| 11 | Punch in on Sunday 23:50 offline; manager approves that week Monday 09:00; sync Monday 10:00 | `409 week_locked` → row "Refusé", action "Demander une correction" (manager must reopen). Logged in `punch_rejections`. |
| 12 | Offline for 4 days, then sync | `422 too_old` for punches older than 72 h; newer ones accepted. Each refused one is convertible to a fix request, prefilled. |
| 13 | Server answers 500/502 for hours | Rows stay pending, backoff up to 5 min, banner after 30 min. No row is ever marked refused or dropped. Works again without user action when the server recovers. |
| 14 | JWT expired during a long offline period | New JWT fetched silently before the first request; queue drains. |
| 15 | Better Auth session expired/revoked while punches are pending | `reauth_required`; nothing deleted; after sign-in with the same account the queue drains. (Today this deletes the queue: F1.) |
| 16 | Sign-out with 2 pending punches, offline | Dialog; if confirmed, rows stay on the phone; the next sign-in of the same user sends them. |
| 17 | User A signs out with pending rows, user B signs in on the same phone | B never sees or sends A's rows. Welcome screen mentions A's waiting punches. A signs in later → sent (or `too_old`). |
| 18 | Tenant switched `clock_mode` to `devices` while punches were queued | `403 self_service_disabled` → rows "Refusé" → fix requests. `me` refreshed; clock screen shows the "pointeuses uniquement" notice. |
| 19 | Offline punch `in` made 700 m from the site (geofence 150 m) | Warning at capture; if confirmed, server answers `422 outside_geofence` at sync → "Refusé" with distance → fix request. The following `out` gets `not_clocked_in` → also listed. |
| 20 | `both` mode: in on the fingerprint clock at 08:00, phone offline with stale cache, employee wants to clock out on the phone | Main control proposes "entrée"; employee uses "Mon état affiché n'est pas le bon ?" → out. At sync the server sees the device `in` before `T` → accepted. |
| 21 | `both` mode: offline phone `in` 08:00, fingerprint `out` 12:00 arrives first, phone syncs 13:00 | `in` accepted as of 08:00 with flag `out_of_order`; the day computes 08:00–12:00. |
| 22 | Two phones, same account, both offline, both punch `in` | First to sync is stored; the second gets `409 already_clocked_in` → "Refusé" → "Ignorer". |
| 23 | Account removed from the company (membership deleted) or employee `left` | `403` → rows "Refusé" with "Contactez votre responsable"; rows stay until dismissed. Server has no record if auth itself failed (acceptable: no employee to attach to). |
| 24 | Demo mode + airplane mode | Same UI path: `demoFetch` already throws when `net.online` is false. Demo server implements §5 (replay, `too_old`, flags). Nothing leaves the phone. |
| 25 | Fix request queued offline, response lost, replay | Same `client_id` → the original row, `200`. One request. |
| 26 | Leave request queued offline; at sync an approved leave overlaps | `409 overlapping_request` → item "Refusé" on the leave screen with the reason; "Modifier et renvoyer" reopens the form with the same values and a **new** `client_id`. |
| 27 | Storage full / SQLite write fails at capture | `enqueue` rejects → the UI shows an error "Pointage non enregistré", never "enregistré". Nothing pretended. |
| 28 | App updated (new version) with pending rows | Schema migration by `meta.schema_version` inside a transaction; rows preserved; the AsyncStorage queue of the old version is imported once (§2.3). |
| 29 | Server older than this contract (`features.offline_sync` missing) | Offline punching disabled with a clear message; online punching works as today. |
| 30 | Double slide within one second | The control is disabled while `enqueue` runs; after it, local state no longer allows the same direction. One row. |

## 7. Implementation plan

Contract = §5. Backend ships first (it is backwards compatible); the app turns the feature on when it sees `features.offline_sync`. The two workstreams do not depend on each other's code: the app develops against the demo API upgraded to the contract.

### 7.1 Backend workstream (`workforce-management`)

1. Migration §5.5.
2. `services/core-api/src/modules/time.rs`: extend `MobilePunch`, `NewPunch`, `PunchRow`/`PUNCH_COLS`, `DayPunch`; implement §5.2 as a pure function `resolve_time(R, occurred_at, sent_at, elapsed_ms) -> (T, flags, offline) | TooOld` (unit-tested without a database) plus the handler steps; rejection logging; event payload.
3. `fixes.rs`, `absence.rs`: `client_id` replay (§5.3), `origin_client_id`.
4. `tenants.rs` `me`: §5.4.
5. `packages/api-client`: types + `clock()` signature with the new optional fields, `requestFix`/`requestLeave` with `client_id`; `client.test.ts`.
6. `apps/app` manager timesheet and fix list: show `offline`/flags chips and the refused-punch context. (Can follow in a second PR; the data is stored from day one.)
7. Docs: `docs/` API notes; remove item 1 from the app's `docs/BACKEND-CHANGES.md`.

**Tests (sqlx tests in `services/core-api/tests/`, new file `offline.rs`, same harness as `api.rs`):** replay returns the same id and `replayed: true` (immediately, and after a later punch exists); replay with another direction → 409; `elapsed_ms` path stores `R − elapsed` and flags skew; no-elapsed path stores `occurred_at + skew` with `time_unverified`; future clamp; `too_old` at 72 h + 1 s, accepted at 72 h − 1 s; `week_locked` for a past approved week, and a replay of an already stored punch in a now-approved week still returns 200; direction checked as of `T` (offline `in` before a later device `out` → accepted with `out_of_order`); two concurrent identical requests (two tasks, `tokio::join!`) → one row; refusals written to `punch_rejections` and re-evaluated on replay; suspended employee → 403; legacy body (no `client_id`) unchanged including the 60 s rule; fix/leave replay by `client_id`; `/v1/me` fields; tenant isolation of `client_id` (same UUID in two tenants → two rows). Unit tests for `resolve_time` in `time.rs`.

### 7.2 App workstream (`waqti-employee-app`)

1. Dependencies: `npx expo install expo-sqlite expo-crypto`; plugin `["expo-sqlite", { useSQLCipher: true }]`; local module `modules/waqti-clock` (Kotlin + Swift, §3.2). Verify the Android release build and the iOS build early: this is the only native risk of the plan.
2. `src/offline/store.ts` (interface + sqlite + memory implementations, key handling §2.4, corruption path, migration from AsyncStorage).
3. `src/offline/uuid.ts`, `src/offline/clockState.ts` (pure), `src/offline/sync.ts` (lanes, classification, backoff, lease, triggers), replacing `src/offline/outbox.ts`. Keep `useOutbox()` as the hook name for screens.
4. `src/state/resource.ts` on the `cache` table with scope, freshness table of §1.1, prefetch list, `updatedAt` exposed; shared `<StaleLine>` in `src/ui/kit.tsx` used by planning, hours, leave, notifications, clock.
5. `src/state/session.tsx`: `reauth_required`, no destructive sign-out, sign-out dialog, scope, capability check; `vendor/api-client` synced (`npm run sync:api-client`); request timeout (wrap `fetch` with `AbortController`, 15 s) in `makeClient`.
6. Screens: `clock.tsx` (enqueue-first, state from `clockState`, "À régler" card, state override link, geofence and clock warnings), `hours.tsx` + `leave.tsx` (queued requests, pending/refused rows, blocked cancellations), `_layout.tsx` banners, `profile.tsx` sign-out, welcome/connect orphan notice. Strings FR/AR in `src/i18n/strings.ts`; all codes in `src/api/errors.ts`.
7. `src/api/demo.ts`: implement §5 (replay by `client_id`, `resolve_time`, `too_old`, flags, `me` additions, `client_id` on fix/leave) and reuse `clockState.ts`.
8. Update `docs/DECISIONS.md` (offline section) and `docs/team/security.md` §2.

**Jest unit tests (`src/__tests__/`):** `clockState.test.ts` (transition table identical to the server's test `punches_follow_from_where_the_person_stands`, 14 h and 20 h limits, rejected rows ignored, sent-not-yet-fetched rows kept); `sync.test.ts` with the memory store and a scripted sender (FIFO, head-of-line on transient errors, continue after final, 401 pauses without failing the row and resumes, 429 `Retry-After`, backoff schedule with fake timers, `kick` during a flush does not start a second flush, lease expiry, replay after simulated lost response sends the identical body except `sent_at`/`elapsed_ms`); `store.test.ts` (scope isolation, sign-out keeps the outbox and clears the cache, AsyncStorage import, a row inserted is returned after "restart" = new store instance on the same backing data); `uuid.test.ts` (v7 format, monotone by time); `demo.test.ts` extended as a contract test (scenarios 1, 3, 4, 12 of §6 against `demoFetch`); `session.test.ts` (401 no longer clears anything). The existing `outbox.test.ts` is ported to `sync.test.ts`.

**Maestro (Android emulator, CI job `emulator` in `.github/workflows/android.yml`), new `maestro/offline.yaml`, demo mode:** launch → demo → `- setAirplaneMode: enabled` → slide "pointer l'entrée" → assert "En attente" and the offline banner → `- stopApp` + `- launchApp` (no `clearState`) → assert the punch is still listed "En attente" and the state is "in" → slide "pointer la sortie" → `- setAirplaneMode: disabled` → `extendedWaitUntil` "Envoyé" visible twice / no "En attente" → open Heures and assert the day shows both punches. Feasible: demo mode honours `net.online` (`src/api/demo.ts`), and `setAirplaneMode`/`toggleAirplaneMode` are Android-only Maestro commands, which matches the CI emulator. Risk: NetInfo on API 34+ emulators can take a few seconds to report the change; use `extendedWaitUntil` with 20 s timeouts, not fixed sleeps. iOS: no airplane-mode control in the simulator; covered by jest and manual test.

**Manual test on a real Android phone against a dev server before release** (cannot be automated): scenarios 5, 6, 7 (clock tampering and reboot), 10 (night shift), 13 (stop the server), 15, 16–17.

### 7.3 Order of delivery

| Step | Backend | App |
|---|---|---|
| 1 | Migration + `POST /me/punches` contract + `/me` fields + tests | Store, sync engine, clockState, demo contract, jest |
| 2 | Fix/leave `client_id` | Clock screen on the new engine; session/reauth/sign-out |
| 3 | Manager UI chips | Cache + stale lines on all screens; queued requests; Maestro offline flow |
| 4 | — | Real-device test against the staging server; then v1.1 background task |

## 8. Open questions for the product owner

1. **Maximum offline age: 72 h?** Covers a weekend without data. Longer (7 days) means more punches arrive after the manager's weekly approval; shorter means more fix requests. The value is one constant on the server.
2. **Refused offline punches become fix requests only when the employee taps "Demander une correction".** Alternative: the server creates the fix request automatically for every refused offline punch. Automatic is safer for the employee but fills the manager's list with cases the employee might not contest (e.g. second phone). Recommended: manual, as designed.
3. **Old punches of another account on a shared phone are kept 60 days and announced on the welcome screen with a masked email.** Acceptable for shared phones in a workshop?
4. **Background sync in v1.1** needs the iOS session token readable while the phone is locked. Accept that trade-off, or keep iOS foreground-only?
