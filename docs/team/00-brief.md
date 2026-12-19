# Brief: Waqti employee mobile app (native, Android first, then iOS)

## Product context
Waqti ("my time", وقتي) is a workforce-management SaaS for Tunisian employers: time & attendance (ZKTeco fingerprint clocks + optional app clocking), shift planning, leave, timesheets, payroll exports, HR file, competences. Languages: French and Arabic (RTL, Tunisian month names like جانفي/أفريل, TND with 3 decimals). Web app design: IBM Carbon (g10 greys + cobalt accent, IBM Plex Sans / Plex Sans Arabic), Personio-like calm density, light "Tunisian touch" (door-stud and star-tile motifs, "Aslema" greeting).

Typical users of the employee app: factory/retail/clinic/hotel workers in Tunisia, often mid/low-range Android phones (Samsung A-series, Oppo, Xiaomi, Infinix), sometimes poor connectivity, shared shifts incl. nights; some office staff on iPhone. Managers also exist but the first app is for EMPLOYEES.

## What exists today (monorepo omarjabloun-hub/workforce-management, local clone workforce-management)
- Backend: Rust axum core-api (services/core-api), Postgres. Auth: API only needs a bearer JWT verified by JWKS; providers dev (POST /v1/dev/token {email} → token, dev only), Clerk, or Better Auth (services/auth in open PR 20, Node, EdDSA JWT plugin at /api/auth). Multi-tenant via `x-waqti-tenant` header.
- Typed TS client: packages/api-client/src/index.ts (+ types.ts). Employee endpoints: GET /v1/me, POST /v1/me/punches {direction in|out|break_start|break_end, latitude, longitude} (company clock_mode devices|self_service|both; geofence per site → 422 position_required / outside_geofence), GET /v1/me/timesheet?week_start, GET /v1/me/shifts?from&to, GET /v1/me/open-shifts (+claim), leave (see client: leave requests/balances), GET /v1/me/team-absences, fix requests GET/POST /v1/me/fix-requests, notifications (+read-all), documents, /v1/me/skills, reviews, dev-actions, career.
- Employee PWA mockup: apps/app/src/mobile/EmployeeApp.tsx (tabs: Pointer, Mes heures, Congés, Planning; geofence + photo at clock-in; swap request). Live employee screens: apps/app/src/live/me.tsx, open-shifts.tsx, strings-clock.ts.
- No production backend is deployed yet (no public API URL). waqti.tn domain exists (marketing site on Cloudflare Workers).

## The new repo
omarjabloun-hub/waqti-employee-app is EMPTY. We build the app there from scratch.

## Constraints
- Cloud build container: Node 22, Java 21, NO Android SDK and dl.google.com is blocked (maven.google.com, Maven Central, Gradle, npm registry work). api.expo.dev blocked (no EAS cloud from here). GitHub Actions is available (ubuntu runners ship the Android SDK; macos runners ship Xcode).
- Omar has a Mac (can build/test iOS in the simulator / on device later).
- First milestone: an APK Omar downloads and installs on an Android phone and actually uses. Since no backend is hosted yet, the app must be usable out of the box (demo mode) AND able to connect to a real Waqti server URL.
- Then: iOS build tested on the Mac. Then: Play Store and App Store publication plan.

## Output requested from you
A concise position memo (max ~600 words, markdown) from YOUR role's perspective, with concrete, decisive recommendations (not surveys). Use web search for anything version-sensitive (framework versions, store policies, SDK levels as of Dec 2026). Do not write app code and do not modify any repository. Write your memo to docs/team/<role>.md and return it as your final message.
