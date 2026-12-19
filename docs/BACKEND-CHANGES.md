# Backend changes the app needs (workforce-management)

The app works with today's API. These changes make it complete and safer. None are done yet.

1. **`POST /v1/me/punches` accepts more fields** (unknown fields are ignored today, so the app already sends them):
   - `client_id` (string): idempotency key. A retried offline punch must not create a second punch. Unique per employee.
   - `occurred_at` (ISO time from the phone): the time of an offline punch. Accept it if it is in the past, not more than ~12 h old, and not before the employee's previous punch; otherwise record the receive time and flag it. The server's own receive time is always stored too.
   - `accuracy_m`, `mocked` (Android fake-GPS flag), later `app_version`: stored with the punch and shown to the manager as a flag ("position imprécise", "position simulée"). Not a block.
2. **Better Auth for a native app** (services/auth, PR 20): enable the `bearer()` plugin so the app can send the session token as `Authorization: Bearer …` to `/api/auth/token`, and return `set-auth-token` on `/api/auth/sign-in/email`. No cookies needed. Consider `@better-auth/expo` later for OAuth/SSO.
3. **Set `AUTH_AUDIENCE` in production**: `crates/auth` skips the audience check when it is unset.
4. **A public, unauthenticated `GET /v1/public/info`** returning the company display name and logo for a server, so the app can show "Atelier Textile Monastir" (not just the host name) before the employee types a password. Helps against phishing with look-alike servers.
5. **Push notifications (v1.1)**: an `/v1/me/devices` endpoint to register FCM/APNs tokens, and the worker sending planning/leave/fix notifications through FCM HTTP v1.
6. **Hosting**: a reachable staging server with a demo company is needed before TestFlight external testing and App Review (reviewers need a login), and before the Play closed test.
