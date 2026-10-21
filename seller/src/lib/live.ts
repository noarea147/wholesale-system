import type { Notification } from "@commerce/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { io } from "socket.io-client";
import { useApi } from "./api";
import { API_URL } from "./config";

/**
 * While the app is open, the API pushes notifications over Socket.io and the desk refreshes at once.
 * Coming back to the foreground refreshes too (the socket sleeps with the app).
 */
export function useLiveOrders(businessId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => queryClient.invalidateQueries({ queryKey: ["orders", businessId] });
    const socket = io(API_URL, {
      transports: ["websocket"],
      auth: (send) => void api.session.accessToken().then((token) => send({ token })),
    });
    socket.on("notification", (n: Notification) => {
      if (n.data.businessId !== businessId) return;
      void refresh();
      if (n.data.orderId) void queryClient.invalidateQueries({ queryKey: ["order", n.data.orderId] });
    });
    const sub = AppState.addEventListener("change", (state) => state === "active" && void refresh());
    return () => {
      socket.disconnect();
      sub.remove();
    };
  }, [api, businessId, queryClient]);
}
