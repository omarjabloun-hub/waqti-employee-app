# Android Expert memo: Waqti employee app

## 1. Identity and SDK levels (decided)
- **applicationId `tn.waqti.employee`**. It can never change after the first Play upload, so lock it now. Use the same value for the iOS bundle ID.
- **targetSdk 36**. Since 31 Aug 2026, Play requires new apps and updates to target Android 16 (API 36). **compileSdk 37** and targetSdk 36 are the Expo SDK 58 defaults (RN 0.88, released 15 Oct 2026). Use SDK 58.
- **minSdk 24** (Android 7, the Expo floor). That covers every A-series, Infinix and Redmi phone our users carry. Don't raise it.
- R8 minify is on by default for release builds in SDK 58. Keep it on, plus `shrinkResources`.

## 2. Permissions (manifest via `app.config.ts`)
- **Allow:** `INTERNET`, `ACCESS_FINE_LOCATION` + `ACCESS_COARSE_LOCATION` (asked at the moment of clock-in, foreground only), `CAMERA` (only if the company has photo clock-in on), `POST_NOTIFICATIONS` (asked after the first login, not at launch), `VIBRATE`.
- **Block** (`android.blockedPermissions`): `ACCESS_BACKGROUND_LOCATION`, `SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_*`, `RECORD_AUDIO`. With no background location there is no Play location declaration and no review video.
- Android 12+ users can grant only "approximate" location. Detect it and show "précise requise pour pointer". Send `mocked` (from `isFromMockProvider`) with the punch so the server can flag fake GPS.

## 3. APK vs AAB, and size
- **Sideload now:** signed **APK**. **Play later:** **AAB** from the same CI job (`bundleRelease`). Play then serves per-ABI splits automatically.
- **Keep `armeabi-v7a`.** Many cheap phones (Android Go, older Samsung A0x/A1x, Infinix) run 32-bit userspace. Build `reactNativeArchitectures=armeabi-v7a,arm64-v8a` (drop x86/x86_64) and turn on **ABI splits plus a universal APK**. The Release then carries `waqti-arm64-v8a.apk` (~25–30 MB), `waqti-armeabi-v7a.apk` and `waqti-universal.apk`. Tell users: "pick universal if unsure."
- Hermes on, no heavy fonts. Subset IBM Plex (Latin + Arabic, 2 weights).

## 4. Release signing
1. Generate the keystore once, locally: `keytool -genkeypair -v -keystore waqti-upload.jks -alias waqti -keyalg RSA -keysize 4096 -validity 10000`.
2. Back it up offline in two places (password manager + encrypted drive). **If you lose it, every sideloaded install must be uninstalled.**
3. Add GitHub secrets: `ANDROID_KEYSTORE_BASE64` (`base64 -w0`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Never commit them.
4. On Play, enroll in **Play App Signing** and choose "**use existing app signing key**" (PEPK export of `waqti-upload.jks`). Then register a separate new upload key. Sideloaded APK users can then update from Play without uninstalling. If Google generates the key instead, moving from sideload to Play needs a reinstall: acceptable before launch, but avoidable.

## 5. GitHub Actions (`.github/workflows/android-release.yml`)
- Trigger: tag `v*` plus `workflow_dispatch`. Runner: `ubuntu-latest`, which ships the Android SDK.
- Steps:
  1. `actions/checkout`
  2. `setup-node@v4` (Node 22, npm cache)
  3. `setup-java@v4` (temurin 17)
  4. `npm ci`
  5. `npx expo prebuild -p android --clean`
  6. Decode the keystore to `$RUNNER_TEMP`
  7. A tiny config plugin wires `signingConfigs.release` from the `WAQTI_*` Gradle properties.
  8. `./gradlew assembleRelease bundleRelease -PversionCode=${{ github.run_number }}`
  9. `apksigner verify`
  10. `gh release create $TAG *.apk *.aab --notes-file CHANGELOG`
- Permissions: `contents: write`. Also run `assembleDebug` on PRs as a build gate.

**How Omar downloads it (private repo):** release assets need a signed-in GitHub session. He opens `github.com/omarjabloun-hub/waqti-employee-app/releases` in **Chrome on the phone, logged in to GitHub**, and taps the `.apk`. Don't use Actions "artifacts": they arrive zipped and expire. If he later shares the app with non-GitHub testers, use Play internal testing (§7), not a public link.

## 6. Sideloading
- **Samsung (One UI):** tap the APK in Chrome → "Settings" → allow *Install unknown apps* for Chrome → Install. If **Auto Blocker** is on (One UI 6+, default on some models), turn it off temporarily under Settings › Security and privacy.
- **Xiaomi (HyperOS):** allow Chrome as an unknown source. Also tap "Install anyway" past the **security scan**, which may demand a Mi-account sign-in. If install keeps failing, turn off *MIUI optimization* in Developer options.
- Play Protect may warn "unknown app". Choose "Install anyway"; don't send the app for scanning.
- **Developer verification:** starting Sep 2026 (ID, SG, TH) and going global in 2027, certified devices will block apps from unregistered developers. **Create the Play Console account early.** Developer verification runs through it, and that keeps the sideloaded APK installable in Tunisia in 2027. A free limited-distribution account (50 devices) is the fallback.

## 7. Play Console
- Tunisia is supported for developer and merchant registration. One-time fee $25 USD.
- **Organization account (recommended):** needs a **D-U-N-S** number (free from Dun & Bradstreet, roughly 2–4 weeks), a company website (`waqti.tn`) and a verified email/phone. It's **exempt from the 12-tester rule** and the store listing shows the company name, which matters for B2B trust.
- **Personal account:** 12 testers opted in for 14 continuous days in closed testing before you can apply for production. That's two-plus weeks of delay, and Omar's name is shown publicly.
- **Data safety form:**
  - Collected: precise location (attendance, not shared), photos (attendance, optional), name/email/user IDs (account management), app activity (attendance records), crash logs.
  - Encrypted in transit: yes. Deletion: on request via the employer, with a web URL.
  - No ads, no selling of data. Privacy policy at `waqti.tn/privacy`.
  - Mark it "App for organization members": login required, so provide reviewer demo credentials (demo mode).

## 8. Push (later, v1.1)
- **FCM** through `expo-notifications`. The Firebase project gives us `google-services.json`, which can be committed (it isn't secret), or kept as a secret if the Security engineer prefers.
- The backend sends through the FCM HTTP v1 API with a service account; the server keeps that key, never the app.
- Notification channels: `planning`, `conges`, `pointage`.
- No tracking SDKs. Firebase Analytics stays off.
