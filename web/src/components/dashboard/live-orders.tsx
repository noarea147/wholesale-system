"use client";

import type { Notification } from "@commerce/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { io } from "socket.io-client";
import { useApi, useApiUrl } from "@/lib/api/client";
import { notificationHref } from "@/lib/notifications";
import { useToast } from "../ui/toast";

/**
 * Live alerts: the API pushes each new notification over Socket.io. A new or moved order refreshes
 * the order lists, pops a toast and counts in the tab title until the desk is looked at.
 */
export function LiveOrders({ businessId }: { businessId: string }) {
  const api = useApi();
  const apiUrl = useApiUrl();
  const queryClient = useQueryClient();
  const toast = useToast();
  const t = useTranslations("dashboard");
  const unseen = useRef(0);

  useEffect(() => {
    const baseTitle = () => document.title.replace(/^\(\d+\) /, "");
    const socket = io(apiUrl, {
      transports: ["websocket"],
      // A fresh access token on every (re)connection.
      auth: (send) => void api.session.accessToken().then((token) => send({ token })),
    });
    socket.on("notification", (notification: Notification) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (notification.data.businessId !== businessId) return;
      void queryClient.invalidateQueries({ queryKey: ["orders", businessId] });
      if (notification.data.orderId) void queryClient.invalidateQueries({ queryKey: ["order", businessId, notification.data.orderId] });
      toast({ title: notification.title, body: notification.body, href: notificationHref(notification) ?? undefined });
      if (document.hidden) {
        unseen.current += 1;
        document.title = `(${unseen.current}) ${baseTitle()}`;
      }
    });
    const onVisible = () => {
      if (!document.hidden) {
        unseen.current = 0;
        document.title = baseTitle();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      socket.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [api, apiUrl, businessId, queryClient, toast, t]);
  return null;
}
