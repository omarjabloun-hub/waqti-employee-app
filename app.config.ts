import type { ExpoConfig } from "expo/config";

/* One config for both platforms. Native folders (android/, ios/) are generated
   by `expo prebuild` and are not committed.

   WAQTI_ALLOW_LAN_HTTP=1 builds a "pilot" app that may also talk plain http to
   a server on a private network (a test server on the office Wi-Fi). Store
   builds leave it unset: https only. */
const allowLanHttp = process.env.WAQTI_ALLOW_LAN_HTTP === "1";
const versionCode = Number(process.env.WAQTI_VERSION_CODE ?? 1);
const version = process.env.WAQTI_VERSION ?? "1.0.0";

const config: ExpoConfig = {
  name: "Waqti",
  slug: "waqti-employee",
  scheme: "waqti",
  version,
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "tn.waqti.employee",
    buildNumber: String(versionCode),
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        "Waqti utilise votre position uniquement au moment où vous pointez, pour vérifier que vous êtes sur votre lieu de travail.",
      CFBundleDevelopmentRegion: "fr",
      CFBundleLocalizations: ["fr", "ar"],
      ITSAppUsesNonExemptEncryption: false,
      ...(allowLanHttp ? { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } : {}),
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [
        {
          NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypePreciseLocation",
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
        },
        {
          NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeEmailAddress",
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
        },
      ],
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults", NSPrivacyAccessedAPITypeReasons: ["CA92.1"] },
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp", NSPrivacyAccessedAPITypeReasons: ["C617.1"] },
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime", NSPrivacyAccessedAPITypeReasons: ["35F9.1"] },
        { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace", NSPrivacyAccessedAPITypeReasons: ["E174.1"] },
      ],
    },
  },
  android: {
    package: "tn.waqti.employee",
    versionCode,
    adaptiveIcon: {
      foregroundImage: "./assets/android-icon-foreground.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
      backgroundColor: "#1747C9",
    },
    permissions: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "VIBRATE"],
    blockedPermissions: [
      "android.permission.ACCESS_BACKGROUND_LOCATION",
      "android.permission.RECORD_AUDIO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.READ_MEDIA_VIDEO",
    ],
    allowBackup: false,
    predictiveBackGestureEnabled: false,
  },
  locales: { fr: "./locales/fr.json", ar: "./locales/ar.json" },
  web: { favicon: "./assets/favicon.png", bundler: "metro", output: "single" },
  plugins: [
    "expo-router",
    "expo-secure-store",
    ["expo-localization", { supportsRTL: true }],
    "expo-font",
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Waqti utilise votre position uniquement au moment où vous pointez, pour vérifier que vous êtes sur votre lieu de travail.",
        isAndroidBackgroundLocationEnabled: false,
        isIosBackgroundLocationEnabled: false,
      },
    ],
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 160, backgroundColor: "#1747C9", dark: { image: "./assets/splash-icon.png", backgroundColor: "#0c2a7a" } },
    ],
    [
      "expo-build-properties",
      {
        android: { targetSdkVersion: 36, usesCleartextTraffic: allowLanHttp, enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true },
        ios: { deploymentTarget: "16.4" },
      },
    ],
    "./plugins/with-android-signing",
  ],
  experiments: { typedRoutes: false },
  extra: { allowLanHttp },
};

export default config;
