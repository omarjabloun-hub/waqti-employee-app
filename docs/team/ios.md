# iOS Expert memo — Waqti Employee (Expo / React Native)

## Decisions
- **Bundle ID:** `tn.waqti.employee`. It follows the waqti.tn domain. Use the same ID as the Android `applicationId` and never change it after the first upload.
- **Stack:** Expo SDK 58 (RN 0.88). We ship a development build or prebuild, not Expo Go. Expo Go for SDK 58 is still rolling out, and our own native config (privacy manifest, localized plist) needs a real build anyway.
- **Minimum iOS:** **16.4**. This is Expo 57/58's floor, and going lower isn't possible. It covers iPhone 8 and newer, which is enough for office staff on iPhone.
- **Toolchain:** Since 28 Apr 2026, App Store uploads must be built with **Xcode 26+ and the iOS 26 SDK**. Expo 58 needs Xcode ≥ 26.4 and targets the iOS 27 SDK. **Use Xcode 27.x (27.3 is current; it needs macOS Tahoe 26.6+).** Expect Apple to require Xcode 27 around April 2027.

## Info.plist strings (via `app.json` `ios.infoPlist` + `locales`)
Only request **when-in-use** location. No background modes, so there is no `Always` key.

| Key | FR | AR |
|---|---|---|
| NSLocationWhenInUseUsageDescription | « Waqti utilise votre position uniquement au moment du pointage pour vérifier que vous êtes sur votre site de travail. » | «يستخدم وقتي موقعك فقط عند تسجيل الحضور للتأكد من وجودك في مكان عملك.» |
| NSCameraUsageDescription | « Waqti utilise l'appareil photo pour la photo de pointage demandée par votre employeur. » | «يستخدم وقتي الكاميرا لالتقاط صورة تسجيل الحضور التي يطلبها مشغّلك.» |
| NSFaceIDUsageDescription (if biometric unlock) | « Déverrouiller Waqti avec Face ID. » | «فتح وقتي باستخدام Face ID.» |

- Set `CFBundleDevelopmentRegion=fr` and `CFBundleLocalizations=[fr, ar]`.
- Use PHPicker for attachments, so no photo-library permission is needed. Set `photosPermission: false` in the expo-image-picker plugin.

## Privacy
- **PrivacyInfo.xcprivacy:** declare it through `ios.privacyManifests` in app.json, with `NSPrivacyTracking=false` and no tracking domains. Required-reason APIs that RN/Expo use:
  - UserDefaults: CA92.1
  - FileTimestamp: C617.1
  - SystemBootTime: 35F9.1
  - DiskSpace: E174.1

  After every SDK bump, check the aggregated manifest in Xcode's privacy report (Archive → Generate Privacy Report).
- **App Store privacy labels:** collected, linked to the user, not used for tracking, purpose App Functionality:
  - Precise Location
  - Photos (clock-in selfie)
  - Name, Email, User ID
  - Other User Content (leave requests, documents)
  - Crash/Diagnostics, only if we add Sentry

  With no tracking, there's no ATT prompt. We need a **privacy policy URL** (waqti.tn/confidentialite).

## Testing on Omar's Mac
1. Install Xcode 27 from the App Store, open it once, and add the iOS Simulator runtime.
2. Run `xcode-select --install`, then install Node 22 LTS, Watchman and CocoaPods (`brew install cocoapods`).
3. In the repo, run `npm ci && npx expo prebuild -p ios && npx expo run:ios`. Prebuild runs `pod install`.

**On his own iPhone:**
- **Free Apple ID:** works with `npx expo run:ios --device`. Builds expire after 7 days, a maximum of 3 apps is allowed, and there's no TestFlight or push. This is enough for a smoke test.
- **Apple Developer Program:** US$99/yr. It's available from Tunisia, paid with an international card (e.g. a Carte Technologique Internationale).
  - **Enroll as an Organization** under the Waqti legal entity. This needs a free D-U-N-S number, which can take 1–4 weeks, plus a website on the company domain. The seller name then shows "Waqti", not Omar's name.
  - Start the D-U-N-S request **now**. Enroll as an Individual only if we're blocked.
- **TestFlight:** internal testers (up to 100, no review) for the team. External groups (up to 10k, light Beta Review) for pilot customers. Builds expire after 90 days.

## Distribution and App Review risks
- **Private "custom app" distribution through Apple Business isn't an option:** Tunisia's row has no Apps & Books. Publish to the public App Store and request **Unlisted App Distribution**, which lets only people with the link find it. That fits B2B.
- **2.1 (demo account):** demo mode alone won't satisfy the reviewer. Before submission, deploy a reachable staging API with a demo tenant. Put the credentials and server URL in the Review Notes, plus a 1-minute screen recording showing clock-in with the geofence disabled for the demo tenant.
- **3.1.3(c) Enterprise Services:** no in-app purchases. Employers pay Waqti outside the app, and the app must show no prices or "subscribe" links.
- **4.2 (minimum functionality):** OK. It's a native UI with clocking, location, camera, notifications and offline queueing, not a web wrapper.
- **4.8:** Sign in with Apple isn't required, because it's company accounts only.
- **5.1.1(v) (account deletion):** this applies only if the app supports account creation, and accounts here are created by the employer. Say so in the Review Notes. Still add a "Demander la suppression de mon compte" screen that files a request to HR, which is cheap insurance.
- **5.1.2:** location is used only at the moment of clocking in, with no background tracking.

## CI: unsigned Simulator build on GitHub Actions
- Runner: `runs-on: macos-26` (GA since Feb 2026). Select the newest Xcode with `sudo xcode-select -s /Applications/Xcode_27*.app`, falling back to 26.4+.
- Steps: `npm ci` → `npx expo prebuild -p ios --no-install` → `cd ios && pod install` →
  ```
  xcodebuild -workspace ios/Waqti.xcworkspace -scheme Waqti -configuration Release \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath build CODE_SIGNING_ALLOWED=NO
  ```
- Zip `Waqti.app` and upload it as an artifact. Omar installs it with `xcrun simctl install booted Waqti.app`.
- macOS minutes count ×10 on private repos, so trigger this on tags or manual runs, not on every push.
- Signed IPA/TestFlight builds come later: fastlane match, or EAS from Omar's Mac (EAS is blocked from our container).
