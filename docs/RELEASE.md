# Getting Waqti onto phones and into the stores

Facts checked by the team on 2026-12-19 (see `docs/team/android.md` and `docs/team/ios.md` for sources). Store rules change: re-check before submitting.

## Stage 1 — Android APK on your phone (now)
Every push to `main` or a `claude/*` branch builds a release APK on GitHub Actions and replaces the **"android-preview"** pre-release.
1. On the Android phone, open the repo in Chrome (it is public: no sign-in needed; if it becomes private, sign in to GitHub first).
2. Go to the repo's **Releases** → *Waqti Android preview* → tap the `.apk`.
3. Android asks to allow installs from Chrome: allow, then install. Play Protect may warn about an unknown app: *Install anyway*.
   - Samsung: if nothing happens, turn off *Auto Blocker* (Settings → Security) for the install.
   - Xiaomi/HyperOS: the security scan may ask you to sign in to a Mi account; accept, or turn off "MIUI optimisation" in developer options if installs keep failing.
4. Open Waqti → *Essayer la démo*, or *Se connecter à mon entreprise* with a server address.

The preview APK is signed with a debug key and may also talk plain http to a server on a private network (e.g. `http://192.168.1.20:8080`, the Mac running `core-api serve` with `AUTH_PROVIDER=dev`). Version builds (`v*` tags) are https only.

**To test against your Mac:** run the API with dev auth (`AUTH_PROVIDER=dev AUTH_DEV_SECRET=… core-api serve --migrate --port 8080`, seeded with `pnpm seed`), put the phone on the same Wi-Fi, connect to `http://<mac-ip>:8080` and sign in as `amira@demo.waqti.tn`. Your company must allow app clocking (clock mode *both* or *self_service*).

## Stage 2 — iOS on the Mac
Needs: macOS Tahoe 26.6+, Xcode 27 (from the App Store) with the iOS Simulator, Node 22, CocoaPods (`brew install cocoapods`), Watchman (`brew install watchman`).
```bash
git clone https://github.com/omarjabloun-hub/waqti-employee-app && cd waqti-employee-app
npm ci
npx expo run:ios                 # prebuild + pods + build + open the Simulator
npx expo run:ios --device        # on your iPhone over USB (free Apple ID: the app expires after 7 days)
npx expo run:ios --configuration Release
```
The "iOS simulator build" workflow (run it by hand in Actions) also produces an unsigned `Waqti.app` for the Simulator: `xcrun simctl install booted Waqti.app`.

## Stage 3 — internal testing
Prerequisite: **a hosted staging API with a demo company** (reviewers and testers need a real login).

**Google Play**
- Developer account: **Organization** (recommended). One-time 25 USD; needs a D-U-N-S number for the company (free, 1–4 weeks: request it now). A *personal* account would need 12 testers opted in for 14 days before production and shows your name publicly.
- Google's developer verification becomes mandatory worldwide in 2027 for apps installed on certified Android phones, even outside Play: registering early keeps sideloaded APKs installable.
- Upload key: generate once and back it up in two offline places:
  ```bash
  keytool -genkeypair -v -keystore waqti-upload.keystore -alias waqti -keyalg RSA -keysize 4096 -validity 10000
  base64 -w0 waqti-upload.keystore   # → repo secret ANDROID_KEYSTORE_BASE64
  ```
  Repo secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Then tag `v1.0.0`: CI builds a signed APK + AAB and creates the release. Use **Play App Signing**.
  Note: the debug-signed preview and the upload-signed app cannot update each other; uninstall the preview first.
- Internal testing track (up to 100 testers, no review), then closed testing.

**Apple**
- Apple Developer Program, 99 USD/year, **Organization** enrollment (same D-U-N-S). Pay with an international card.
- Archive in Xcode (or fastlane) → TestFlight: up to 100 internal testers without review; external testers after a light review.

## Stage 4 — public stores
**Play Console listing**
- Privacy policy URL (e.g. `https://waqti.tn/confidentialite`), Data safety form: precise location (app functionality, not shared, not sold), email and name (account), app activity (attendance records); encrypted in transit; deletion on request via the employer.
- Demo credentials for Google's reviewers (staging server) + note that the demo mode works without an account.
- Target audience: adults, workplace app. No ads.

**App Store**
- Privacy labels: precise location, name, email, user ID, linked to the user, app functionality only, no tracking. Privacy manifest is generated from `app.config.ts`.
- Review notes: B2B app for employees of Waqti customers; demo account on staging + "Essayer la démo"; location only at clock-in; accounts are created by the employer, deletion is requested from HR (screen in Profil).
- Apple Business Manager (private "custom apps") is not available in Tunisia: publish publicly, optionally ask for **Unlisted App Distribution** (findable by direct link only).
- No in-app purchase and no prices in the app (companies pay Waqti outside the app).

## Checklist before the first store build
- [ ] Staging API hosted, demo company seeded, reviewer accounts
- [ ] Backend changes 1–4 in `docs/BACKEND-CHANGES.md`
- [ ] Upload keystore created and backed up, secrets set
- [ ] D-U-N-S number, Play Console org account, Apple Developer org account
- [ ] Privacy policy page live, lawyer check of the privacy texts
- [ ] Sentry (EU region, PII scrubbing) or no crash reporting: decide
- [ ] Icon, screenshots (FR + AR), store descriptions in French and Arabic
