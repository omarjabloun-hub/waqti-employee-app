# PM memo: Waqti employee app v1.0

**Product goal:** a worker on a Samsung A-series phone on a night shift can clock in, see when they work next, and ask for leave or a punch fix in Arabic or French, even with a weak network.

## MVP v1.0, in priority order
1. **Pointer (clock in/out/break):** one large button that shows the next action. GPS only when the site has a geofence. Show clear errors for `position_required` and `outside_geofence`. **Offline queue:** each punch keeps the device time, is sent when the network returns, and shows its own status (B-015/B-018). This is the reason the app exists.
2. **My planning:** my shifts for this week and next (`/me/shifts`). Overnight shifts show as one block, for example "22:00 → 06:00 (+1)". A cached copy is shown when offline.
3. **My hours:** the week's timesheet (`/me/timesheet`), with missing punches flagged. A **fix request** starts from the flagged day (B-016).
4. **Leave:** balances, a request form (type, dates, half day, reason), my requests and their status, and cancel.
5. **Notifications:** an in-app list with a badge, read-all, and pull to refresh. No push notifications in v1.0.
6. **Profile/settings:** language FR/AR (full RTL), server/company, sign out, app version, and a "send diagnostics" option.

**Explicitly OUT of v1.0:** push notifications (FCM/APNs, v1.1), open-shift claims and swaps (v1.1, B-041/B-042), selfie at clock-in (privacy: INPDP), documents and letters (B-029), skills/reviews/career, self-service personal data, manager screens, biometric sign-in (v1.1), home-screen widgets, and dark mode beyond what the OS does by default.

## Navigation
Four bottom tabs, matching the PWA mockup so the vocabulary stays consistent: **Pointer · Planning · Mes heures · Congés**. A bell in the header opens Notifications. An avatar in the header opens Profile. Pointer is the start screen. Fix requests live inside Mes heures, not in a tab. In RTL the tab order mirrors.

## First launch: demo vs real server
The welcome screen (the "Aslema / أهلا" greeting) offers two buttons:
- **"Essayer la démo"** loads seeded local data (a fake company "Atelier Sfax", night shifts, one missing punch, a 21-day leave balance). Everything works offline against an in-memory mock of the api-client. A permanent orange "DÉMO" ribbon is shown, and nothing leaves the device. "Quitter la démo" is in Profile.
- **"Se connecter à mon entreprise"** asks for the server URL (default `https://api.waqti.tn`, editable), the company code (the tenant), and a sign-in. Until Better Auth/Clerk is hosted, a **dev token sign-in (email)** is allowed only when the build flag `ALLOW_DEV_LOGIN` is set. It must be off in store builds (security owns this). HTTPS only, except for `http://10.x`/`192.168.x` in debug builds.
- The demo is implemented as a mock behind the same typed client interface, so every screen has one code path.

## "Install the APK and use it": success criteria
- A signed release APK attached to a GitHub Release (built by Actions). Omar installs it on a real Android 10+ phone with the "unknown sources" prompt only, under 30 MB.
- A cold start reaches the Pointer screen in under 3 s on a mid-range phone.
- In demo mode, every v1.0 flow can be completed end to end in FR and in AR (RTL correct, Tunisian month names, 24 h time).
- Airplane mode: clock in, then reconnect. In demo mode the punch's status moves from "en attente" to "envoyé". Against a local server, the punch lands with the original time.
- Connected to a locally run core-api (same Wi-Fi, debug build): sign in, clock in, and the punch shows in the web timesheet.
- No crash in 30 minutes of exploratory use. Android back button and rotation behave correctly.

## Release roadmap
| Stage | What | Exit gate |
|---|---|---|
| R0 APK sideload (now) | GitHub Actions builds the release APK (ubuntu runner), uploaded to a GitHub Release | The criteria above pass on Omar's phone |
| R1 iOS on the Mac | The same codebase runs in the iOS Simulator, then on Omar's iPhone via a free personal team | Parity with R0. Location permission strings in FR/AR |
| R2 Internal testing | Play Console internal track (AAB) + TestFlight (needs the paid Apple Developer Program). A real hosted staging API is a hard prerequisite | 5–10 pilot employees at one pilot company for 2 weeks |
| R3 Stores | Play: privacy policy on waqti.tn, Data Safety form (location, identifiers), current target API level. A new personal Play account needs a closed test with 12+ testers for 14 days, so **open an organization account** to avoid this. App Store: privacy labels, a demo account for review (demo mode helps), an explanation of why location is used | Pilot sign-off, B-011 lawyer check on displayed rules |

Store distribution should be an **unlisted/B2B-style** listing ("for employees of Waqti customers") so the review team understands the app needs an employer account. Demo mode makes the app reviewable.

## Decisions I need from the team
- Mobile/Android: confirm that the stack can produce an APK on GitHub Actions without EAS cloud.
- Security: token storage in Keystore/Keychain, the dev-login build flag, certificate pinning yes or no.
- UI/UX: the Pointer screen must be usable at arm's length on a night shift, so a dark-friendly palette and touch targets of at least 56 dp.

Timeline target: R0 in 1 week, R1 in +1 week, R2 once staging hosting exists (blocked on the platform thread), R3 about 4 weeks after R2.
