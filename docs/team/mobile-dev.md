# Mobile Developer memo — stack and build pipeline

## Decision: React Native with Expo SDK 58 (New Architecture), using Expo's tools for local builds. No EAS cloud.
| Option | Verdict |
|---|---|
| **RN + Expo 58** | ✅ The team already writes TS/React, so `@waqti/api-client` runs as is. Expo modules cover location, camera, secure storage and fonts. Prebuild produces plain Gradle and Xcode projects, so we don't need EAS. |
| Flutter | ❌ It means learning Dart and rewriting the typed client and string catalogs. Its RTL support is good, but that doesn't make up for the rewrite. |
| Compose/Kotlin Multiplatform | ❌ Best on Android, but Compose on iOS is young, and our TypeScript code can't be reused. |
| Capacitor around the PWA | ❌ Quickest demo, but it's a webview. Mid-range Androids will feel slow, background location and offline storage are awkward, and Apple guideline 4.2 is a risk for thin wrappers. |

## Versions to pin (checked with `npm view` on 2026-12-19)
- `expo@58.1.4`. That pins `react-native@0.88.2` and `react@19.3.0` (from expo's `bundledNativeModules.json`). Don't move to RN 0.89.1 yourself.
- From the SDK, installed with `npx expo install`: expo-router ~58.1.1, expo-secure-store ~58.0.4, expo-location ~58.0.24, expo-camera ~58.0.15, expo-localization ~58.0.5, expo-font ~58.0.12, expo-sqlite ~58.0.19, expo-build-properties ~58.0.12, expo-notifications ~58.1.12 (phase 2), @react-native-community/netinfo 12.0.1, react-native-reanimated 4.7.1, jest-expo ~58.0.17.
- Other packages: @tanstack/react-query 5.108.9 (plus `-persist-client` and `query-async-storage-persister` at the same version), zustand 5.1.0, i18next 27.2.15, react-i18next 18.0.3, @expo-google-fonts/ibm-plex-sans 0.4.1, @expo-google-fonts/ibm-plex-sans-arabic 0.4.2, @testing-library/react-native 14.1.1.
- TypeScript: npm `latest` is now 7.1.2 (the Go port). Pin **~5.9** until `expo install --check` and typed routes say 7 is supported.
- New Architecture is the only mode (`newArchEnabled=true`), with Hermes. Set `compileSdk`/`targetSdk` to **36** through expo-build-properties; Play has required API 36 since 31 Aug 2026. minSdk stays at the RN default (24). The iOS deployment target is 16.4.
- Use npm with a committed lockfile and `.npmrc save-exact=true`. Skip pnpm workspaces: Metro and autolinking are simpler with npm.

## Project structure
```
app/            expo-router: (auth)/login, server.tsx · (tabs)/pointer, planning, conges, heures, plus
src/api/        client.ts (createClient + token + tenant), demo/ (mock fetch + fixtures)
src/offline/    outbox.ts (SQLite punch queue), sync.ts
src/i18n/       fr.json, ar.json, format.ts (TND 3 decimals, Tunisian month names)
src/ui/         Carbon-ish tokens, components
vendor/api-client/  copied from the monorepo
maestro/        e2e flows   ·   plugins/   config plugins (signing, network security)
```

## Data, caching, offline
- **Demo mode comes for free.** `createClient` accepts a `fetch` option, so demo mode passes in a mock fetch that serves fixtures. The login screen asks for a server URL or "Mode démo". The token goes in SecureStore, settings in zustand persisted to SQLite kv-store.
- TanStack Query handles caching. `onlineManager` follows NetInfo and `focusManager` follows AppState. The query cache is persisted to `expo-sqlite/kv-store` so planning and timesheet screens open offline.
- **Punch outbox.** Each punch is written to SQLite first (`id uuid, direction, lat, lng, occurred_at, attempts, last_error`), shown at once as "en attente", then flushed in order when the phone reconnects, returns to the foreground, or the user pulls to refresh. A 422 (`outside_geofence`, `position_required`) is a final answer shown to the user and is never retried. Only network errors and 5xx are retried, with backoff. **Backend change needed:** `POST /v1/me/punches` has to accept `client_id` (idempotency key) and `occurred_at`, with a server-side limit on clock skew. Security should sign off on that.

## i18n and the FR↔AR switch
- i18next with JSON catalogs. Use `Intl` from Hermes for numbers; Tunisian month names come from our own table. Layouts use only `start`/`end`; directional icons are flipped when `I18nManager.isRTL`.
- In app.json, set the `expo-localization` plugin with `supportsRTL: true`.
- Switching language: save the new locale, call `I18nManager.allowRTL(true)` and `I18nManager.forceRTL(lang==='ar')`, then call **`reloadAppAsync()` from `expo`**. It works in release builds without expo-updates, so we don't need `DevSettings` (dev only) or an updates server. Before the reload, a confirmation sheet says "L'application va redémarrer". When the app starts, if the saved locale and `isRTL` disagree, it fixes them and reloads once.

## Fonts
Embed IBM Plex Sans and IBM Plex Sans Arabic (400, 500, 600) at build time with the `expo-font` config plugin. That avoids a runtime fetch and a font flash. Font family is picked by locale.

## Reusing @waqti/api-client: vendor it
The new app is a separate repo, and a git dependency on a pnpm monorepo subfolder is fragile. Instead, `scripts/sync-api-client.sh <sha>` copies `index.ts`, `types.ts` and `client.test.ts` into `vendor/api-client/` and records the source SHA. A CI check flags drift. The client has no framework dependencies; it uses only fetch, URLSearchParams and Blob, which work under Hermes. Metro resolves the `./types.ts` import with `.ts` included, but a unit test will confirm `qs()` works under jest-expo.

## Testing
- Unit and component tests: jest-expo with RN Testing Library, covering the outbox state machine, formatters, both API modes and RTL rendering snapshots.
- End to end: **Maestro** 2.x, installed from its GitHub release (not npm). Flows: demo login, clock in offline then sync, FR→AR switch. They run on PRs in `reactivecircus/android-emulator-runner` and locally on the iOS simulator.

## Build pipeline (no Expo cloud)
**Android, GitHub Actions (`ubuntu-latest`, which has the Android SDK):**
setup-node 22, setup-java Temurin 17, Gradle cache, `npm ci`, `npx expo prebuild -p android --clean --no-install`, then `cd android && ./gradlew assembleRelease` (`bundleRelease` later for Play).
- Signing: the keystore is a base64 GitHub secret, decoded at build time and injected by a small config plugin through `signingConfigs`.
- The `apk` is uploaded as an artifact and attached to a GitHub Release on tag `v*`. Omar installs it with "Install unknown apps".
- `android/` and `ios/` are gitignored, so the config plugins are the source of truth.
- A GitHub runner never has to reach dl.google.com through our proxy.

**iOS, on Omar's Mac (Xcode 26, CocoaPods):** `npm ci`, then `npx expo prebuild -p ios`, then `npx expo run:ios` for the simulator, `--device` for an iPhone, or `--configuration Release` for a production-like build. A `macos-latest` CI job runs `xcodebuild` for the simulator as a compile check. TestFlight builds come later through Xcode Archive or fastlane.
