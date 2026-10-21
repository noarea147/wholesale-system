import type { ExpoConfig } from "expo/config";

/**
 * Build-time settings (set them in the EAS build profile or the shell):
 *   EXPO_PUBLIC_API_URL  the API, e.g. https://api.example.com   (required for real builds)
 *   APP_NAME             shown under the icon (default "Seller")
 *   EAS_PROJECT_ID       from `eas init`; needed for push notifications
 *   APP_ID               bundle id / package name (default com.commerce.seller)
 */
const appId = process.env.APP_ID ?? "com.commerce.seller";

const config: ExpoConfig = {
  name: process.env.APP_NAME ?? "Seller",
  slug: "commerce-seller",
  scheme: "commerce-seller",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  ios: { supportsTablet: true, bundleIdentifier: appId },
  android: {
    package: appId,
    adaptiveIcon: {
      backgroundColor: "#1f57c7",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    // Arabic phones get a right-to-left layout (flexbox rows and paddings mirror automatically).
    ["expo-localization", { supportsRTL: true, supportedLocales: ["fr", "en", "ar"] }],
    ["expo-notifications", { color: "#1f57c7", defaultChannel: "orders" }],
  ],
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4100",
    eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined,
  },
};

export default config;
