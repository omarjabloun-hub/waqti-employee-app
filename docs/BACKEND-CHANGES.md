# Backend changes the app needs (workforce-management)

The app works with today's API. These changes make it complete and safer.

1. **Offline-sync contract for `POST /v1/me/punches`** (done on the server in PR 24 and PR 26; the app is built against it, see `docs/OFFLINE-SYNC.md`). The app sends `direction`, `client_id`, `occurred_at`, `queued`, `sent_at`, `elapsed_ms`, `latitude`, `longitude`, `accuracy_m`, `mocked`, `app_version`, and relies on:
   - one punch per `client_id`; a retry is answered 200 with the stored punch and `replayed: true`; `merged_into` also counts as recorded; another direction or time under the same key is 409 `client_id_conflict`;
   - a 2xx body that is the punch (`id`, `direction`); `voided_at` + `fix_request_id` when the time was not believed (shown "À valider par votre responsable");
   - a refusal the employee must see is a 4xx **with the error envelope** (`{ error: { code } }`); anything without it is retried, then set aside, never dropped;
   - 401 with the envelope only for an invalid or expired token (the punch then waits for a sign-in);
   - `GET /v1/me/timesheet` punches carry `client_id` (and the id returned by the POST), which is how the app stops showing its own copy;
   - `GET /healthz` answering JSON without credentials (the app's "is the server there" probe).
   - still open on the server side: `packages/api-client/src/types.ts` does not declare `elapsed_ms` on `ClockRequest` yet (the handler accepts it since PR 26). The vendored copy is now an exact copy of the monorepo's (`vendor/api-client/SOURCE_COMMIT`); the app passes `elapsed_ms` through a widened parameter type until the type has it.
   - worth adding later: an idempotency key (`client_id`) on leave and fix requests, so the app can queue them offline too. Until then they are online only.
2. **Better Auth for a native app** (services/auth, PR 20): enable the `bearer()` plugin so the app can send the session token as `Authorization: Bearer …` to `/api/auth/token`, and return `set-auth-token` on `/api/auth/sign-in/email`. No cookies needed. Consider `@better-auth/expo` later for OAuth/SSO.
3. **Set `AUTH_AUDIENCE` in production**: `crates/auth` skips the audience check when it is unset.
4. **A public, unauthenticated `GET /v1/public/info`** returning the company display name and logo for a server, so the app can show "Atelier Textile Monastir" (not just the host name) before the employee types a password. Helps against phishing with look-alike servers.
5. **Push notifications (v1.1)**: an `/v1/me/devices` endpoint to register FCM/APNs tokens, and the worker sending planning/leave/fix notifications through FCM HTTP v1.
6. **Hosting**: a reachable staging server with a demo company is needed before TestFlight external testing and App Review (reviewers need a login), and before the Play closed test.
