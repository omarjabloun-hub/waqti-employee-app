# Team decisions — Waqti employee app v1

Six role memos (in `docs/team/`) were written independently on 2026-12-19 by a Product Manager, a UI/UX designer, a Mobile Developer, an Android expert, an iOS expert and a Cyber Security engineer. This file records what the team settled on, where they disagreed, and what was built.

## Stack
**React Native + Expo SDK 58 (React Native 0.88, New Architecture, Hermes), one codebase for Android and iOS.**
Chosen over Flutter (rewrite in Dart), Compose Multiplatform (young on iOS, no reuse of our TypeScript) and Capacitor around the PWA (webview feel on mid-range Android, App Store 4.2 risk). The typed API client from the monorepo runs unchanged: it is vendored in `vendor/api-client` (sync with `npm run sync:api-client`).

- Navigation: expo-router (file routes in `src/app`), custom tab bar.
- No Expo cloud (EAS): `expo prebuild` + Gradle on GitHub Actions for Android, Xcode on the Mac for iOS. `android/` and `ios/` are generated, never committed.
- Data: a small cached resource hook (`src/state/resource.ts`) with the last copy kept on the phone so screens open offline. TanStack Query was proposed; we kept the dependency count down for v1 and can switch later without touching screens.
- Offline (details in `docs/OFFLINE-SYNC.md`, which describes the code as shipped; `docs/OFFLINE.md` is the earlier design):
  - **What is queued:** punches only. Each is written to the phone before anything else, sent with a `client_id` the server records once, oldest first, by the account that made it. Leave and correction requests are online only (the server has no idempotency key for them).
  - **States the employee sees:** "Enregistré sur le téléphone" (pending), "Session expirée" (needs a sign-in), "Bloqué, contactez le support" (set aside, retried by itself, never removable), "Envoyé", "À valider par votre responsable" (the server keeps it without counting it until the manager validates: time over 72 h old or in the future), "refusé par le serveur" with the reason. Only punches that count or are on their way drive the clock state and the worked time.
  - **FIFO against a punch that never gets through:** network failures are retried for ever and block the queue (order matters). Answers that are not Waqti's (404/405 from a proxy, a 2xx that is not the punch) 5 times, or 5xx 12 times, set the punch aside as "blocked" so the others can go; it is retried at start, on "Synchroniser maintenant", when the server is reachable again, after any punch gets through and every 15 min. Later punches then go as `queued: true`, which the server never refuses for the order.
  - **Live or queued:** `queued: false` only for the first attempt within 60 s of the tap, with nothing older unsent, and before the screen has said "Enregistré sur le téléphone".
  - **Account scope:** server origin + company id + user id. The token is stored in one record with its owner's scope and is only used by that scope, so a crash in the middle of a change of account cannot send A's punches with B's token. Upgrading from a build with a bare token asks for one sign-in.
  - **Uptime clock:** `modules/waqti-clock` (Android `SystemClock.elapsedRealtime()`, iOS `mach_continuous_time()`, plus a boot id). Each punch keeps the reading; each send attempt adds `elapsed_ms`, left out after a reboot or where the module is missing. The server's time minus `elapsed_ms` is the punch's time, whatever the phone's clock says.
  - **Online** means the configured server answers (a LAN server without internet counts); the phone's network status is only a hint.
  - **Storage:** AsyncStorage, one key rewritten whole, checked on read, damaged content copied aside. A failed write frees the read cache and tries again.
  - **Encrypted at rest (2026-12-21):** the punch queue, the copies of screens' data and the stored session are sealed with XChaCha20-Poly1305 (`@noble/ciphers` 2.5.0, pure JavaScript, MIT; Hermes has no WebCrypto and CI is the only place native code is built, so no native crypto module). One 256-bit key per install, made with `expo-crypto`, kept in the Keystore / Keychain through `expo-secure-store` ("when unlocked, this device only": not in backups). Each value is bound to the name of its storage key. Rules when the key fails: a queue that does not open is copied aside and reported, never dropped in silence; a queue is never written over while the key cannot be read; with no key at all a punch is written in clear rather than lost; the cache is simply thrown away. Chosen over SQLCipher (the earlier design): same protection for one small value rewritten whole, no native code, no data migration to a database. The web build (previews) is not encrypted. Details in `docs/OFFLINE-SYNC.md`, "Encryption at rest".
- TypeScript stays on 6.x (what the Expo template pins), not 7.x.
- Identifiers: `tn.waqti.employee` on both stores. Android targetSdk 36 (Play requirement since 31 Aug 2026), minSdk 24. iOS 16.4+.

## Product scope v1.0 (PM)
Four parts on one continuous page, Pointer first: **Pointer · Planning · Heures · Congés**, a bell (notifications) and a profile button in the header.

| In v1.0 | Out (later) |
|---|---|
| Clock in / out / break, position at clock-in only | Push notifications (v1.1, FCM / APNs) |
| Offline punch queue with per-punch status | Open-shift claims and swaps (v1.1) |
| My planning (this / next week, night shifts as one block) | Selfie at clock-in (INPDP, see security) |
| My hours (week totals, days to fix, "Signaler un oubli") | Documents, payslips, letters |
| Leave: balance, request, withdraw, colleagues off | Skills, reviews, career |
| Notifications list (in-app) | Manager screens, biometric unlock, widgets |
| Profile: FR/AR, company, server, privacy, sign out | |

**First launch:** "Se connecter à mon entreprise" or "Essayer la démo". The demo is a fake API inside the app (`src/api/demo.ts`) behind the same client, so every screen has one code path; nothing leaves the phone, and a "Mode démo" strip stays on screen. It also gives store reviewers something to try.

## Look and feel
The app uses Waqti's own design, the same as the web app and the site (since 2026-12-24, see the last entry of this file). Tokens in `src/ui/theme.ts`, parts in `src/ui/kit.tsx`.
- White page, ink text, hairlines. One blue (`#1747c9`) for what you press, what you chose and people who are here. Amber waits for someone, red is missing or wrong, green is done: small areas only, and never the colour alone, always with an icon and a word.
- A square is a time, a circle is a person. Square corners, 4 px between blocks, no shadow, no gradient, no coloured card edge.
- Shifts: the later in the day, the darker the blue. Night is ink.
- Type: Changa for titles, Cairo for text (both hold Latin and Arabic letters), "Waqti Heures" for hours (figures of one width). All bundled.
- Icons: our own set (`src/ui/icon-paths.ts`), mirrored in Arabic where it points somewhere. No second set.
- Titles say the news ("Vous travaillez demain de 22:00 à 06:00."), `src/i18n/news.ts`.
- Dark mode follows the phone (night-shift workers clock in in the dark). "Reduce motion" is respected: nothing slides, the state changes at once.
- Arabic: full RTL mirroring with start/end layout, times kept left-to-right, Tunisian month names (جانفي، فيفري، أفريل، جوان، جويلية، أوت…), Arabic plurals, "Aslema / عسلامة". Switching language restarts the app once (`reloadAppAsync`), as React Native requires for layout direction.
- Touch targets ≥ 44 pt (64 for the slider), text scales with the phone setting (big hours capped at 1.25×).

## Security (Cyber Security engineer, OWASP MASVS 2.1 L1 + PRIVACY)
- **Server address:** https only. Plain http is accepted only for private-network addresses (a test server on the office Wi-Fi) and only in "pilot" builds (`WAQTI_ALLOW_LAN_HTTP=1`, which the preview APK uses); version-tag builds are https only. URLs with credentials are refused. The host is shown before the sign-in form.
- **Sign-in:** the app asks the server which provider it runs. Dev servers (`AUTH_PROVIDER=dev`) sign in with an email only. Production: Better Auth email + password (`/api/auth/sign-in/email`); the session token is kept in the Keystore/Keychain (expo-secure-store, this-device-only); the short-lived JWT for core-api (`/api/auth/token`) stays in memory and is refreshed before expiry or after a 401.
- No certificate pinning in v1 (companies may host their own server; a wrong pin locks everyone out).
- **Clock-in fraud:** the server stays authoritative for time and geofence. The app sends the position (only at clock-in, no background location permission), its accuracy and Android's "mock location" flag so the server can flag, not block, suspicious punches.
- **Privacy:** no photo, no biometrics in the app. A plain-language privacy screen (Law 2004-63, employer is the controller) and an account-deletion screen that points to HR (accounts are created by the employer).
- `allowBackup=false` on Android; background location, storage, media, microphone and overlay permissions are explicitly removed from the manifest.

## Disagreements and how they were settled
- *Tabs:* UI/UX wanted a 5th "Plus" tab; PM wanted 4 tabs with profile in the header. Built with 4 tabs (fewer targets, bigger labels in Arabic).
- *Offline punch time:* the Mobile Developer and the PM want an offline punch to keep the phone's time; Security wants server time to stay authoritative. Settled: the app sends `occurred_at` (phone time, never rewritten), `client_id`, `queued`, `sent_at` and `elapsed_ms` (uptime clock), and the server decides (dedupe on `client_id`, correct a wrong phone clock from `elapsed_ms` or `sent_at`, hold for the manager a time it cannot believe, flag the rest). See `docs/OFFLINE-SYNC.md`.
- *Confirm step:* UI/UX proposed an auto-confirm after 1.5 s with Annuler; built as an explicit Confirmer button to avoid accidental punches.

## Where the code is
```
src/app/            routes (expo-router): welcome, connect, clock (the page), notifications, profile
src/screens/        the four parts of the page: Clock, Planning, Hours, Leave
src/api/            demo API, error messages
src/auth/           server URL rules, sign-in adapters, secure storage
src/offline/        server reachability, punch outbox, clock-screen timeline, server clock, uptime, storage rules, vault (encryption at rest)
modules/waqti-clock local Expo module: uptime clock and boot id (Kotlin, Swift)
src/state/          session + API client, cached resources
src/i18n/           FR/AR strings, Tunisian dates
src/ui/             tokens, components, icons, logo, the page and its bar (Flow), the clock (TableClock), days and months
assets/source/      drawings of the app icon and splash
vendor/api-client/  typed client copied from workforce-management
maestro/            end-to-end smoke test run on an Android emulator in CI
plugins/            config plugin: Android release signing from CI secrets
```

## 2026-12-20 · Clock screen and brand (Omar's review)

- Logo: the app now uses the same mark as the web app and site (three colleagues around a clock, `docs/brand/waqti-logo.svg` in workforce-management). Icons, adaptive icon and splash regenerated from it.
- No coloured side edges on cards, notices or toasts. Tone is carried by the icon and a soft background only.
- "Pointer l'entrée" round button replaced by one hero panel: live time (or worked time once in), status chip, today's shift, and a slide-to-confirm control ("Glisser pour pointer l'entrée"). Sliding past 80 % punches directly, so the confirmation sheet is no longer needed for the normal path; a tap or a screen-reader activation still opens the sheet. Mirrored in Arabic.

## 2026-12-24 · Waqti's own design (confirmed by the product owner)

The product owner confirmed a new design for the site, the web app and this app. It replaces the Carbon look and IBM Plex here.

- **One continuous page.** Pointer, Planning, Heures and Congés follow each other. The bar at the bottom stays: its blue line follows the scroll, a tap goes to a part, Android's back button goes to the top first. The clock is drawn first and alone; the other parts come a moment later, so the punch is never slowed down.
- **The logo is the clock.** Its hands show the time and the person at the top is you: a step away and amber before the entry and during a break, seated and blue at work, an empty place when the day is over. The person moves with your thumb on the slider.
- **Slide to clock stays** as decided on 2026-12-20: past 80 % it punches, a tap or a screen reader opens the confirmation. The exit slider is ink instead of red: leaving work is not an error.
- **Leave:** a month to touch the days in, with your own leave and how many colleagues are away. One square per day of leave earned.
- **Mes heures:** each day is a band (planned, worked, breaks left out, the missing end in dashed red).
- New app icon, adaptive icon, monochrome icon, splash and favicon from the new logo.
- **Leave codes.** The request form assumed the code "CA" for the yearly leave, which only the demo knew. The server's codes are `annual`, `sick`, `family`, `maternity`, `recovery`, `unpaid` (`services/core-api/src/defaults.rs`), so a request sent without touching the type would have been refused. The form now takes "annual", or the company's first type. The demo uses the real codes.
- The demo company is a general one ("Groupe Sahel", team "Vente"): Waqti is for any business.
- `src/ui/mark.ts` is the same file as `packages/ui/src/mark.ts` in workforce-management; icons and tokens come from there too. Change them there first.
