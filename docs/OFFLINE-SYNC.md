# Offline and sync

An employee's punch must never be lost, never be recorded twice, never be sent with another account, and the employee must always see what is on the phone and what the server has confirmed. This file says how the app keeps those four promises. Code: `src/offline/`, `src/state/client.ts`, `src/state/session.tsx`; tests: `src/__tests__/outbox.test.ts`, `timeline.test.ts`, `client.test.ts`, `demo.test.ts`.

## The road of a punch
1. **Confirm.** The punch gets a `client_id` (UUID v4 from expo-crypto) and the phone's time, and is written to the phone's storage. Only then does anything else happen.
2. **Position.** The GPS fix is added (45 s at most; a punch whose app was killed meanwhile leaves without it).
3. **Send.** The outbox sends it. This is the only path, online or not. The screen waits 6 s for the answer, then says "Enregistré sur le téléphone, sera envoyé dès que possible" and lets the employee go.
4. **Confirmed.** On any 2xx the punch is marked `sent` and stays in the queue until the timesheet from the server lists it (or 36 h), so the screen never shows a gap or the same punch twice.

## States
| State | Meaning | Leaves it when |
|---|---|---|
| `pending` | on the phone, to send or being retried | the server answers |
| `needs_login` | the server answered 401 | the same account signs in again, or "Synchroniser maintenant" |
| `sent` | confirmed (2xx, including `replayed` and `merged_into`) | the timesheet lists it, or after 36 h |
| `refused` | final refusal: a 4xx carrying a Waqti error code | the employee taps "Retirer de la liste" |

What an answer means (`classify` in `outbox.ts`):
- no answer, timeout, unreadable body, 5xx, 408, 425, 429: retry;
- a 4xx **without** the API's error envelope (proxy, captive portal): retry, never a refusal;
- 401: `needs_login`;
- 403 `forbidden` on the first two attempts: retry (the server can answer that while it links a brand-new member), then final;
- any other 4xx with an error code (`outside_geofence`, `position_required`, `self_service_disabled`, `client_id_conflict`, sequence errors on a live tap…): `refused`, shown with the reason.

## Order and retries
- Oldest first, per account. A failed send stops the pass: nothing overtakes it (the server relies on the order).
- A final refusal does **not** stop the pass. The server judges each punch on its own; the refused one stays visible and the employee can use "Signaler un oubli".
- Backoff: 1–2 s, 2–4 s, 4–8 s … capped at 5 min, with jitter. It never gives up.
- Immediate triggers, which skip the wait: network back, app to the foreground, a new punch, "Synchroniser maintenant". A trigger during a pass is not lost: one more pass follows.
- Time limits: 20 s per request (`src/api/http.ts`, AbortController), and 30 s per send in the outbox whatever the request does.
- The outbox does not wait for the phone to say "online" (that signal can be wrong behind a firewall); it is only a trigger and what the banner shows.

## Sent once
Every attempt for a punch repeats the same `client_id`, `direction` and `occurred_at`. The server records a `client_id` once and answers a retry with the stored punch (`replayed: true`). So a lost answer, a timeout, or a crash between the server's answer and the phone's write all end with one punch. Per attempt the app also sends `queued` (false only for the first attempt within 90 s of the tap, in the same run of the app) and `sent_at` (the phone's clock when sending).

## With the right account
- Each queued punch carries a **scope**: server URL + employee id (`demo` for the demo). The outbox is opened for one scope at a time and only touches that scope's punches. Another account's punches stay on the phone, invisible to it except for a count.
- The token lives under one key. Every sign-in and sign-out bumps an epoch first, and an API client refuses a token read after its epoch moved, so a request prepared for A cannot leave with B's token (`client.test.ts`).
- **Sign-out never deletes unsent punches** of a real account. The employee is warned, offered "Synchroniser maintenant", and told the punches stay on the phone until they sign in here again with that account. Leaving the demo deletes the demo's punches with the demo's data.
- **Expired session (401):** no automatic sign-out any more. Data and punches stay, a banner and a notice offer "Se reconnecter" (same server, e-mail prefilled). For Better Auth the short-lived JWT is renewed once before a 401 is believed.
- The read cache is also keyed by scope.

## Storage
- `waqti.outbox.v2` = `{ v: 2, items: [...] }`, rewritten whole at every change through one write queue. Memory changes at once, a send waits for the write.
- Unreadable or partly damaged content is copied to `waqti.outbox.corrupt.<time>` before anything is written; readable punches are kept; a notice tells the employee.
- A queue that could not be read at start is merged in before the first write, so it is not erased.
- A failed write is reported; the punch then lives in memory and is still sent.
- Migration: `waqti.outbox.v1` is read once, its punches go to the account signed in (v1 emptied the queue at sign-out, so they are that account's), `failed` becomes `refused`, then the old key is removed.

## Clock
`occurred_at` is the phone's time at the tap, unchanged across retries. The app does not correct it: the server compares `sent_at` with its own receive time and corrects or flags a wrong phone clock. The app measures the gap from the `Date` header of the API's answers only to warn the employee ("L'heure de ce téléphone est décalée") when it is a minute or more, and notes it with the queued punch.

## Other writes
Leave requests, withdrawals and "Signaler un oubli" are **not** queued: the server has no idempotency key for them, so a blind retry could create two. Offline they are disabled with an explanation; what was typed stays in the form. If the server does not answer, the message says the request may have arrived and the list is reloaded so the employee checks before sending again. Marking notifications read is retried at the next visit.

## Reads
Screens open from the copy on the phone. When it could not be refreshed, a line under the title says how old it is ("Hors connexion · données du 14:05"). After punches are sent, the week and clock data are reloaded.

## Not done: sync while the app is closed
`expo-background-task` could run a pass every 15 minutes or so at the system's discretion. Left for later: it adds a native module and a second entry point, iOS gives it no guarantee, and the session token is stored "when unlocked, this device only", so a locked phone could not send anyway. Today a queued punch leaves the next time the app is opened or comes to the foreground.

## Trying it
Demo → Profil → "Simuler une coupure réseau". Punch, see "Sur le téléphone", switch the network back: the punches turn to "Envoyé".
