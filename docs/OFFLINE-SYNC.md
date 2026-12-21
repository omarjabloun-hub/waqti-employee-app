# Offline and sync (as shipped)

An employee's punch must never be lost, never be recorded twice, never be sent with another account, and the employee must always see what is on the phone and what the server has done with it. This file says how the app keeps those promises. It describes the code as it is; `docs/OFFLINE.md` is an earlier design and is superseded where it differs.

Code: `src/offline/`, `src/state/client.ts`, `src/state/account.ts`, `src/state/session.tsx`, `modules/waqti-clock/`.
Tests: `src/__tests__/outbox.test.ts`, `sealed-storage.test.ts`, `vault.test.ts`, `timeline.test.ts`, `client.test.ts`, `demo.test.ts`; on a real Android build `maestro/offline.yaml`.
Server contract: `workforce-management`, `services/core-api/src/modules/clocking.rs` (PR 24 and PR 26).

## The road of a punch
1. **Confirm.** The punch gets a `client_id` (UUID v4 from expo-crypto), the phone's time (`occurred_at`) and the phone's uptime reading, and is written to the phone's storage. Only then does anything else happen. A second tap in the same instant is ignored (a ref, not React state).
2. **Position.** The GPS fix is added (45 s at most; a punch whose app was killed meanwhile leaves without it).
3. **Send.** The outbox sends it. This is the only path, online or not. A live send is given 8 s; without an answer the screen says "Enregistré sur le téléphone, sera envoyé dès que possible" and lets the employee go.
4. **Answer.** The punch is marked `sent` (or `held`, see below) only on a 2xx whose body is that punch: it has an `id` and the `direction` that was sent. It stays in the queue until the timesheet from the server lists it (or 36 h), so the screen never shows a gap or the same punch twice.

## States
| State | What the employee sees | Meaning | Leaves it when |
|---|---|---|---|
| `pending` | "Enregistré sur le téléphone" | on the phone, to send or being retried | the server answers |
| `needs_login` | "Session expirée · Se reconnecter" | Waqti answered 401 with its error envelope | the same account signs in again, any request of this account succeeds, or "Synchroniser maintenant" |
| `blocked` | "Bloqué, contactez le support" | set aside after repeated answers that were not usable (below), or unsendable as stored | the server accepts it at a later try. Never removable by hand |
| `sent` | "Envoyé" | recorded and counted (2xx, including `replayed` and `merged_into`) | the timesheet lists it, or after 36 h |
| `held` | "À valider par votre responsable" | recorded but **not counted**: the answer has `voided_at` and `fix_request_id`, because the time could not be believed (over 72 h old, or in the future). The server filed a correction request for the manager | the request is decided, the employee taps "Retirer", or after 14 days |
| `refused` | "refusé par le serveur" + the reason | final refusal: a 4xx carrying a Waqti error code | the employee taps "Retirer" |

`held` and `refused` punches do not drive the clock state (out / in / break) and are not worked time. `pending`, `needs_login` and `blocked` punches do: they are the employee's punches, on their way.

What an answer means (`classify` and `isAck` in `outbox.ts`):
- no answer, timeout, unreadable body, 5xx, 408, 425, 429: **retry**; nothing overtakes;
- a 4xx **without** the API's error envelope (a proxy, a captive portal, a wrong path: 404, 405, and also a 401 or 403 written by something on the way): **stuck**. Never a refusal, never "sign in again";
- a 2xx that is not this punch (no `id`, another `direction`, empty): **stuck** too;
- 401 with the envelope: `needs_login`;
- 403 `forbidden` on the first two attempts: retry (the server can answer that while it links a brand-new member), then final;
- any other 4xx with an error code (`outside_geofence`, `position_required`, `self_service_disabled`, `client_id_conflict`, sequence errors on a live punch…): `refused`, shown with the reason. The week and the clock data are reloaded at once, since the screen was showing something the server does not agree with.

## Order, retries, and punches that cannot get through
- Oldest first, per account. A failed send stops the pass: nothing overtakes it.
- A final refusal does **not** stop the pass. The server judges each punch on its own.
- Backoff: 1–2 s, 2–4 s, 4–8 s … capped at 5 min, with jitter. Network failures are retried for ever and never set a punch aside.
- **Decision (FIFO against a punch that never gets through).** A punch that is answered 5 times in a row with something that is not Waqti's (a "stuck" answer), or 12 times with a 5xx, becomes `blocked`: it is shown to the employee, it no longer holds back the punches behind it, and it is tried again by itself at the start of the app, on "Synchroniser maintenant", when the server becomes reachable again, after any other punch gets through, and every 15 minutes. It is never deleted and cannot be removed by hand: it is evidence. Sending later punches first is safe because, with an older punch still on the phone, they go as `queued: true`, which the server records at their own time without judging the order.
- A stored punch that cannot be sent as it is (its `client_id` is not one the server accepts) is kept `blocked` with "montrez cet écran au support". It is never sent under another key.
- Immediate triggers, which skip the wait: server reachable again, app to the foreground, a new punch, "Synchroniser maintenant". A trigger during a pass is not lost: one more pass follows.
- Time limits: 20 s per request (`src/api/http.ts`), 30 s per send in the outbox, 8 s for a live send.

## Live or queued
`queued: false` (the server may refuse the punch for its place in the sequence, its position, or the company's clock mode) is sent only while the employee is still waiting for the answer: first attempt, within 60 s of the tap (the server's own `DOUBLE_TAP`), nothing older of this account still on the phone, and before the screen has said "Enregistré sur le téléphone". Once the screen has said that, the punch only ever goes as `queued: true`, which the server always records (and flags for the manager when needed). If the live request is still out at that moment, the outbox stops waiting for it; the retry carries the same `client_id`, so whatever the first request did on the server is found again.

## Sent once
Every attempt for a punch repeats the same `client_id`, `direction` and `occurred_at`. The server records a `client_id` once and answers a retry with the stored punch (`replayed: true`); the same `client_id` with another direction or time is a `client_id_conflict` (409, final). Per attempt the app also sends `queued`, `sent_at` (the phone's clock when sending) and `elapsed_ms`.

## Time: the uptime clock
- `occurred_at` is the phone's wall clock at the tap, unchanged across retries.
- `elapsed_ms` is how long ago the punch was made, measured on a clock the user cannot set: `modules/waqti-clock` reads `SystemClock.elapsedRealtime()` on Android and `mach_continuous_time()` on iOS (both count deep sleep), with a boot identifier (`Settings.Global.BOOT_COUNT`, `kern.bootsessionuuid`). The reading at the tap is stored with the punch; at **each** send attempt the app sends the difference with the reading of that moment. The server then places the punch at "its own clock minus elapsed", whatever the phone's wall clock says.
- After a reboot (another boot identifier, or a clock that went back), and where the module does not exist (web, jest, Expo Go, builds made before it), `elapsed_ms` is left out and the server falls back to `occurred_at` corrected with `sent_at`.
- The app never corrects a punch's time itself. It measures the gap with the server from the `Date` header of the API's answers only to warn the employee when it is a minute or more, and to place punches that are still on the phone in the list (`bestKnownMs` in `timeline.ts`): same reasoning as the server when the uptime is known, otherwise the phone's time plus the measured gap. Punches of the queue always keep the order they were made in.
- A confirmed punch shows the time the server recorded.

## With the right account
- **Scope.** Each queued punch, the read cache and the stored token carry the scope of their account: `v3|<server origin>|<company id>|<user id>` (`demo` for the demo). It does not change when an administrator links the user to an employee record, nor with the way the server's address was typed. Punches queued by earlier builds under `<server url>|<employee or user id>` are brought to the new name when that same account is signed in (`legacyScopeMatcher`); nobody else's are touched.
- **The token is stored with its owner.** Secure storage holds one record, `waqti.auth.v2` = `{ token, scope }`, written in one go, after the server has said whose token it is (`GET /v1/me`, asked with the token in memory only). The session (`waqti.session.v2` = `{ session, me }`) is written after it. An API client made for a scope only uses a record that names that scope. So if the app is killed in the middle of a change of account, the old session comes back next to a token that names another scope: the token is not used, the old account is shown "Session expirée · Se reconnecter", and its queued punches wait. They cannot leave with the other account's token.
- A bare token left by an earlier build (`waqti.token`) says nothing about its owner: it is deleted, and the employee signs in once more after the update. Data and punches are kept.
- Every sign-in and sign-out bumps an epoch first, and an API client refuses anything it read after its epoch moved.
- The outbox is opened for one scope at a time and only touches that scope's punches. Another account's punches stay on the phone, invisible except for a count. The demo never takes punches of another origin, so leaving the demo (which deletes the demo's punches with the demo's data) cannot delete a real one.
- **Sign-out never deletes unsent punches** of a real account.
- **Expired session:** no automatic sign-out. Only a 401 in Waqti's own words counts. As soon as a request of the account succeeds again, punches that were waiting go by themselves.

## Online means "the company's server answers"
`src/offline/net.ts`. Not "the phone has internet": a server on the office network works without internet. The state follows the result of the last request to the configured server (an answer in JSON: reachable; network error, timeout or an answer that is not the API's: not reachable). The phone's own network status is only a hint: no network interface at all (airplane mode) is offline at once; any change of network means "try again". While the server is unreachable and the app is in front, the app asks `GET /healthz` again with a growing delay (5 s to 60 s). The outbox does not wait for any of this: it has its own retry timer. In the demo, the "server" is reachable exactly when the phone has a network and no outage is simulated.

## Storage
- `waqti.outbox.v2` = `{ v: 2, rev, items: [...] }` in AsyncStorage, sealed (see "Encryption at rest"), rewritten whole at every change through one write queue. Memory changes at once, a send waits for the write.
- Every stored punch is checked when read (`sane`): scope, direction, time, id; a position or uptime reading that makes no sense is dropped, the punch is kept.
- Unreadable or partly damaged content is copied to `waqti.outbox.corrupt.<time>` before anything is written; readable punches are kept; a notice tells the employee. If the copy itself cannot be written (after freeing the read cache), the stored queue is not written over: the write is reported as failed and the copy is tried again at the next write.
- A queue that could not be read at start is merged in before the first write, so it is not erased.
- A write that fails is tried again after deleting the read cache (punches come first), then reported; the punch then lives in memory and is still sent. A write that does not answer within 8 s is treated as failed; if it lands later, the current state is written again over it.
- The read cache (`waqti.cache.*`) is trimmed at start: copies older than 45 days go, and at most 80 are kept.
- **Web (previews and screenshots only):** several tabs share the key. A tab re-reads and merges before it writes, under a Web Lock when the browser has them, and adopts what another tab wrote (`storage` event). Every punch is kept once, the copy that has gone further wins, and what a tab removed is not brought back by another's older copy. Two tabs may send the same pending punch at the same time; the server's `client_id` rule makes that harmless.

## Encryption at rest
Code: `src/offline/vault.ts`. What is on the phone's storage is sealed, so that a copy of the app's files (a backup, a rooted or stolen phone read while locked, a support dump) shows no punch, no position, no planning and no name.

**What is sealed**
| Storage key | Content | Sealed |
|---|---|---|
| `waqti.outbox.v2` | queued punches, with position | yes |
| `waqti.outbox.corrupt.<time>` | copies of queues that could not be read | yes (see below) |
| `waqti.cache.<scope>::<resource>` | planning, hours, leave, notifications, profile | yes; stored as `{ at, box }`, the date is repeated outside so that trimming opens nothing |
| `waqti.session.v2` | server address, and who is signed in (name, email, company) | yes |
| `waqti.clock.v1`, language, demo data | server origin and clock difference, `fr`/`ar`, fake data | no: nothing personal |

The **names** of the storage keys are not hidden: a cache key shows the account's scope (server origin, company id, user id) and which screens were opened.

**How**
- **Cipher:** XChaCha20-Poly1305 from `@noble/ciphers` 2.5.0 (MIT, pure JavaScript, no dependency; the 1.0 release was audited by Cure53, later releases were not audited again). React Native's Hermes has no WebCrypto, and a native crypto module could only be compiled and tried in CI. The version is pinned exactly; `vault.test.ts` checks the published test vector.
- **Key:** 32 random bytes from `expo-crypto` (`getRandomBytes`: the system's generator), one per install, stored in the Android Keystore / iOS Keychain through `expo-secure-store` under `waqti.vault.key.v1` with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. It is not in iCloud/iTunes backups and does not move to another phone; Android has `allowBackup=false`. It is read once at start and then held in memory. A new key is read back from the Keystore before it is used. It is never logged.
- **Nonce:** 24 fresh random bytes for every write (large enough that random nonces never meet).
- **Bound to its place:** the associated data is `waqti.vault.v1\n<storage key name>`. A sealed value copied under another key (a cached copy put in the place of the queue, one account's cache under another's name) does not open.
- **Stored form:** `wq1.` + base64(`nonce[24] | ciphertext | tag[16]`). Stored JSON never starts with `wq1.`, which is how a value written in clear by an earlier build is recognised.
- **Cost:** sealing or opening 50 kB takes about 20 ms in a JavaScript interpreter on a desktop processor; the queue is a few kB. Nothing is opened to trim the cache.

**Coming from a build that stored in clear**
- *Queue.* Read as before, then sealed by the write that follows, under the same storage key. One `setItem` replaces the value: the phone holds either the clear queue or the sealed one, never neither. Killed before that write, the clear queue is still there and the next start does the same thing again. The key is made (and kept) before anything is sealed with it.
- *Session.* Read, then sealed in place at the next start.
- *Cache.* Copies in clear are still shown, and sealed one by one by the trim at start (deleted if there is no key to seal them).
- *Copies kept aside* (`waqti.outbox.corrupt.*`) written in clear by earlier builds are sealed at start.
- A queue in clear is still accepted afterwards (the fallback below writes one). The seal protects what is on the phone from being read, and from being damaged or swapped unnoticed; it does not stop the owner of an unlocked, rooted phone from editing the app's data. The server remains the judge of every punch.

**When the key fails**
| Case | Queue | Cache | Session |
|---|---|---|---|
| **The key is gone**: the app's data was restored on another phone (iOS backups contain the storage, not the key), the Keystore was reset, or the value was damaged or tampered with. A new key is made. | The sealed queue is copied **untouched** to `waqti.outbox.corrupt.<time>`, the notice "Des pointages en attente n'ont pas pu être relus…" is shown (`storageProblem: "corrupt"`), and a new queue starts. Nothing is dropped in silence, but the punches in that copy can only be read with the lost key: the employee is told to warn HR. | The copy is deleted when it is read; the screen loads from the server. | Signed out (the token was in the same Keystore). Queued punches wait for the same account. |
| **The key cannot be read right now** (the Keystore throws or does not answer within 8 s). No new key is made. | The stored queue is left exactly as it is (`storageProblem: "read"`). New punches live in memory and are sent; their write is reported as failed ("Le téléphone n'arrive pas à enregistrer…") until the key can be read, at which point the stored punches are merged in front of them. The Keystore is asked again at most every 30 s. | Nothing shown from the phone, nothing deleted, nothing written. | Signed out for this start. |
| **No key can be had and there is no sealed queue to protect** (first start on a phone whose Keystore does not work). | Written **in clear**, as before this change: a punch on the phone in clear is better than a punch lost. Sealed at the first start where the key is there. | Not stored. | Stored in clear, sealed later. |

A sealed copy kept aside opens only with the key and under the name `waqti.outbox.v2`; one that was in clear is sealed under its own name.

**Web (previews and screenshots, demo data only):** no Keystore, so nothing is sealed there: values are stored in clear in `localStorage` exactly as before.

**To watch on real phones**
- Development builds: `expo-crypto` falls back to `Math.random` when the debugger runs the JavaScript remotely. Release builds always use the system's generator.
- iOS: the key is readable only while the phone is unlocked. The app reads it at start, in front of the user, and keeps it in memory, and nothing runs in the background, so this is not expected to bite; if a start ever happens while locked, the second row of the table applies and the next start is normal.
- The first start after the update seals up to 80 cached copies, one after the other.

## Other writes
Leave requests, withdrawals and "Signaler un oubli" are **not** queued: the server (PR 24, PR 26) accepts no idempotency key on them, so a blind retry could create two. While the server is unreachable they are disabled with an explanation; what was typed stays in the form.

## Reads
Screens open from the copy on the phone. When it could not be refreshed, a line under the title says how old it is. The week and the clock data are reloaded after punches are sent, after any refusal, when the app comes back to the foreground and when the server becomes reachable again.

## Not done
- Hiding the names of the storage keys (they show the account's scope), and a way for support to export a copy kept aside.
- **Sync while the app is closed** (`expo-background-task`): the system gives no guarantee and the token is stored "when unlocked, this device only". A queued punch leaves the next time the app is opened or comes to the foreground.
- Queueing leave and correction requests: needs an idempotency key on the server.

## Trying it
- Demo → Profil → "Simuler une coupure réseau", or airplane mode. Punch, see "Enregistré sur le téléphone", bring the network back: the punch turns to "Envoyé".
- `maestro/offline.yaml` does this on the Android build in CI, with a kill and a restart in the middle.
