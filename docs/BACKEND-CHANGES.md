# Backend changes the app needs (workforce-management)

The app works with today's API. These changes make it complete and safer.

1. **Offline-sync contract for `POST /v1/me/punches`** (done on the server; the app is built against it, see `docs/OFFLINE-SYNC.md`). The app sends `direction`, `client_id`, `occurred_at`, `queued`, `sent_at`, `latitude`, `longitude`, `accuracy_m`, `mocked`, `app_version`, and relies on:
   - one punch per `client_id`; a retry is answered 200 with the stored punch and `replayed: true`; `merged_into` also counts as recorded;
   - a refusal the employee must see is a 4xx **with the error envelope** (`{ error: { code } }`); anything without it is retried;
   - 401 only for an invalid or expired token (the punch then waits for a sign-in);
   - `GET /v1/me/timesheet` punches carry `client_id` (and the id returned by the POST), which is how the app stops showing its own copy;
   - still open: the vendored `vendor/api-client/types.ts` was extended by hand (optional `client_id`, `received_at`, `claimed_at`, `flags`, `replayed`, `merged_into`… on `Punch`, `client_id`/`flags` on `DayPunch`). Sync it from the monorepo once the client there has them, and widen `clock()`'s parameter type.
   - worth adding later: an idempotency key on leave and fix requests, so the app can queue them offline too.
2. **Better Auth for a native app** (services/auth, PR 20): enable the `bearer()` plugin so the app can send the session token as `Authorization: Bearer …` to `/api/auth/token`, and return `set-auth-token` on `/api/auth/sign-in/email`. No cookies needed. Consider `@better-auth/expo` later for OAuth/SSO.
3. **Set `AUTH_AUDIENCE` in production**: `crates/auth` skips the audience check when it is unset.
4. **A public, unauthenticated `GET /v1/public/info`** returning the company display name and logo for a server, so the app can show "Atelier Textile Monastir" (not just the host name) before the employee types a password. Helps against phishing with look-alike servers.
5. **Push notifications (v1.1)**: an `/v1/me/devices` endpoint to register FCM/APNs tokens, and the worker sending planning/leave/fix notifications through FCM HTTP v1.
6. **Hosting**: a reachable staging server with a demo company is needed before TestFlight external testing and App Review (reviewers need a login), and before the Play closed test.
