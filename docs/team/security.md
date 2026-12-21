# Security memo — Waqti employee app (Cyber Security Engineer)

Baseline: **OWASP MASVS v2.1 (L1 + MASVS-PRIVACY)**, tested with MASTG. L2 and resilience controls (MASVS-RESILIENCE) come later, when there is a store release with real tenants.

## 1. Sign-in & tokens
- **Flow:** Better Auth with **`@better-auth/expo` (1.7.x)** using **email + password, with email OTP as the reset and first-login path**. Native screens, no WebView. OAuth/PKCE in the system browser only if a tenant later needs SSO. Expo's `expoClient` keeps the Better Auth session in `expo-secure-store`. On the server, add the app scheme (`waqti://`) to `trustedOrigins`.
- **core-api JWT:** call `GET /api/auth/token` with the session to get a **short-lived EdDSA JWT (≤15 min)**. Keep it **in memory only** and fetch it again when it expires or on a 401. Never persist it. Server: set `AUTH_AUDIENCE` (today `aud` is skipped when unset) and include `activeOrganizationId`. The tenant comes from the token. The `x-waqti-tenant` header must never override it.
- **Dev provider:** `/v1/dev/token` must be reachable **only in demo/dev builds**. Production builds must not contain the code path at all (build-time flag). `refuse_dev_in_production` stays on in the server.
- **Session lifetime:** 30 days sliding. Sign-out revokes the session on the server and wipes SecureStore. Optional biometric re-unlock (`expo-local-authentication`) gates the app, not the token.

## 2. Storage
- SecureStore (Keychain `WHEN_UNLOCKED_THIS_DEVICE_ONLY` / Android Keystore-backed) holds **only** the session token and the server URL.
- **Never store:** passwords, OTPs, JWTs on disk, punch photos (upload from a temp file, then delete), payslips/documents outside the app cache, or anything in AsyncStorage beyond UI preferences. Turn off Android auto-backup for app data (`allowBackup=false`).
- An offline punch queue, if built, must be **encrypted, server-timestamped on receipt, and flagged `offline`**.
- *As built (2026-12-21):* the queue, the read cache and the stored session are in AsyncStorage, sealed with XChaCha20-Poly1305 under a per-install key that SecureStore holds (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). So SecureStore now holds the session token and that key. What is left in clear in AsyncStorage: the language, the measured clock difference with the server's origin, demo data, and the names of the storage keys. See `docs/OFFLINE-SYNC.md`, "Encryption at rest", including what happens when the key is lost. MASTG storage tests on a rooted emulator should now find no punch, position, name or email in the app's files.

## 3. Network
- **HTTPS only** in release builds: ATS on, no `usesCleartextTraffic`. Cleartext only in the dev/demo variant for LAN testing.
- **No certificate pinning for v1.** Tenants may self-host, the domains are unknown, Cloudflare rotates certificates, and a wrong pin bricks the app. Revisit SPKI pinning for the `*.waqti.tn` SaaS only once the infrastructure is stable.

## 4. Server URL (phishing risk)
Default to the Waqti SaaS. A custom server is configured from the **"Change server" screen**, never from deep links. Rules: **https only**; fetch `/.well-known/waqti.json` (or `/v1/public/tenant`) and **show the company name and domain for confirmation** before the login form; show the domain under the password field. Typing in a new server wipes the existing session.

## 5. Clock-in fraud
The server is already authoritative for time (`Utc::now()` in `mobile_punch`) and for the geofence. Keep both. Device time is never trusted.
- **Block (server):** outside the geofence, missing position, `clock_mode = devices`.
- **Flag, don't block:** mock location (`mocked` on Android, `isFromMockProvider`), poor accuracy (>100 m), rooted/jailbroken devices, device clock skew >2 min, position reuse. Each flag is shown to the manager on the timesheet. **Backend change needed:** `MobilePunch` should accept `accuracy_m`, `mocked`, `device_time`, `app_version` and store them as flags.
- **Later (store release):** Play Integrity Standard and App Attest tokens, verified on the server and flagged first, enforced per tenant later.

## 6. Photo at clock-in (Law 2004-63, INPDP)
A photo is personal data. Face recognition would be **biometric processing**, which needs **prior INPDP authorization**. Decision: **photo is off by default in v1**. If a tenant enables it: **no face recognition**, an on-screen notice explaining the purpose, the employer responsible for its INPDP declaration, **90-day maximum retention**, stored in the tenant's private bucket, visible only to the manager or HR, never kept in the phone gallery, and the front camera opened only when the employee taps.

## 7. Logging & crash reporting
Use Sentry (EU region) with `sendDefaultPii=false` and a scrubber that removes tokens, emails, names, coordinates, URLs with query strings and request bodies. No `console.log` in release (babel strip). Crash reports carry the tenant ID hash and app version only.

## 8. Screen protection
`expo-screen-capture` (`FLAG_SECURE`, plus an iOS blur in the app switcher) on the **login/OTP, payslip/documents and HR file** screens. The clock screen stays capturable for support.

## 9. Supply chain
Commit the lockfile and install with `npm ci`. Run `npm audit --audit-level=high` and OSV-Scanner in CI, with Dependabot or Renovate (weekly). Keep native modules to Expo SDK–vetted packages and avoid random native modules. Pin GitHub Actions to commit SHAs. Store signing keys only in GitHub encrypted secrets or Play App Signing and never commit them. Run secret scanning (gitleaks).

## 10. Pre-release checklist
- [ ] Release build: no dev token path, no cleartext, `debuggable=false`, R8/Hermes on, `allowBackup=false`
- [ ] Only SecureStore holds secrets (check with MASTG storage tests on a rooted emulator)
- [ ] JWT `aud`/`iss` verified, tenant comes from the claim, 401 triggers re-fetch, sign-out revokes the session
- [ ] Server URL: https-only and company-name confirmation
- [ ] Geofence and timestamps on the server, fraud flags stored and visible to managers
- [ ] Permissions minimal: location *when in use* only, camera only if photo is on, no background location
- [ ] Screen capture blocked on sensitive screens, logs scrubbed, Sentry PII off
- [ ] Clean `npm audit`, OSV and gitleaks runs, signed with the upload key, SBOM attached
- [ ] Privacy policy URL, Play Data Safety form and iOS privacy manifest / nutrition label match reality
- [ ] In-app account deletion request (required by both stores)
