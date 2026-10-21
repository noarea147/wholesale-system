import type { Notification } from "@commerce/sdk";

/** Where a notification leads, from what it points to. */
export function notificationHref(n: Notification): string | null {
  const { orderId, businessId, applicationId, locationId } = n.data;
  if (businessId && orderId) return `/dashboard/${businessId}/orders/${orderId}`;
  if (businessId && n.type === "LOW_STOCK" && locationId) return `/dashboard/${businessId}/stock?location=${locationId}`;
  if (businessId && applicationId) return `/dashboard/${businessId}/customers?tab=applications`;
  if (orderId) return `/account/orders/${orderId}`;
  if (applicationId) return "/account/applications";
  return null;
}
