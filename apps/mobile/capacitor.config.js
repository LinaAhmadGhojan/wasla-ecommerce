// The app is a native shell around the Wasla web app. Point CAPACITOR_SERVER_URL at the deployed site
// (https://your-domain) when building a release APK. Default = Android emulator → host machine (Next dev on :3030).
const url = process.env.CAPACITOR_SERVER_URL || "http://10.0.2.2:3030";

/** @type {import('@capacitor/cli').CapacitorConfig} */
module.exports = {
  appId: "com.wasla.store",
  appName: "وصلة",
  webDir: "www",
  server: { url, cleartext: url.startsWith("http://"), androidScheme: url.startsWith("https://") ? "https" : "http" },
  android: { allowMixedContent: false, backgroundColor: "#016D77" },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: "#016D77", androidScaleType: "CENTER_INSIDE", showSpinner: false },
    StatusBar: { style: "DARK", backgroundColor: "#016D77" },
  },
};
