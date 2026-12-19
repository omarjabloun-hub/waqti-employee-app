/* Signs Android release builds with the upload key when its details are in
   the environment (CI secrets). Without them, release builds fall back to the
   debug key, which is fine for local testing only. Keeps signing out of the
   generated android/ folder, which is not committed. */
const { withAppBuildGradle } = require("expo/config-plugins");

const BLOCK = `
    signingConfigs {
        upload {
            if (System.getenv("WAQTI_KEYSTORE_FILE")) {
                storeFile file(System.getenv("WAQTI_KEYSTORE_FILE"))
                storePassword System.getenv("WAQTI_KEYSTORE_PASSWORD")
                keyAlias System.getenv("WAQTI_KEY_ALIAS")
                keyPassword System.getenv("WAQTI_KEY_PASSWORD")
            }
        }`;

module.exports = function withAndroidSigning(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (g.includes("WAQTI_KEYSTORE_FILE")) return c;
    g = g.replace(/signingConfigs\s*\{/, BLOCK.trimStart().replace("signingConfigs {", "signingConfigs {") + "\n");
    // The release build type uses the upload key when it is configured.
    g = g.replace(
      /(release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/,
      '$1signingConfig System.getenv("WAQTI_KEYSTORE_FILE") ? signingConfigs.upload : signingConfigs.debug',
    );
    c.modResults.contents = g;
    return c;
  });
};
