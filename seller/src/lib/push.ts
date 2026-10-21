import type { Client } from "@commerce/sdk";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { EAS_PROJECT_ID } from "./config";
import { t } from "./i18n";

const PUSH_TOKEN_KEY = "push-token";

// A new order while the app is open: show it and ring.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export type PushState = "on" | "off" | "unavailable";

/**
 * Asks for permission and registers this phone's Expo push token with the API, so new orders
 * ring here even when the app is closed. Push needs a real device and an EAS project.
 */
export async function enablePush(api: Client): Promise<PushState> {
  if (!Device.isDevice || !EAS_PROJECT_ID) return "unavailable";
  // Android 13+: the permission prompt only appears once a channel exists.
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("orders", {
      name: t("appTitle"),
      importance: Notifications.AndroidImportance.MAX,
      sound: "default",
      vibrationPattern: [0, 400, 200, 400],
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return "off";

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
  await api.me.pushDevices.register({ token, platform: Platform.OS === "ios" ? "ios" : "android" });
  await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
  return "on";
}

/** On sign-out: this phone stops receiving the account's notifications. */
export async function disablePush(api: Client): Promise<void> {
  const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  if (!token) return;
  await api.me.pushDevices.remove(token).catch(() => undefined); // the session may already be gone
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
}

/** Where a tapped notification leads: the order it is about. */
export function orderRouteFromPush(data: unknown): `/${string}/orders/${string}` | null {
  const { businessId, orderId } = (data ?? {}) as { businessId?: unknown; orderId?: unknown };
  return typeof businessId === "string" && typeof orderId === "string" ? `/${businessId}/orders/${orderId}` : null;
}
