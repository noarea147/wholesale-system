import { isApiError } from "@commerce/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { colors } from "@/components/ui";
import { ApiProvider } from "@/lib/api";
import { orderRouteFromPush } from "@/lib/push";

/** Tapping a "new order" notification opens that order. */
function useOpenTappedNotifications() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const route = last ? orderRouteFromPush(last.notification.request.content.data) : null;
    if (route) {
      router.push(route);
      void Notifications.clearLastNotificationResponseAsync();
    }
  }, [last]);
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 10_000, retry: (count, error) => count < 2 && !(isApiError(error) && error.status < 500) } },
      }),
  );
  useOpenTappedNotifications();
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerTintColor: colors.brand, contentStyle: { backgroundColor: colors.bg } }} />
      </ApiProvider>
    </QueryClientProvider>
  );
}
