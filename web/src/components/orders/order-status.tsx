"use client";

import type { CustomerOrder } from "@commerce/sdk";
import { useTranslations } from "next-intl";
import { Badge } from "../ui/feedback";

export type OrderStatus = CustomerOrder["status"];

const tones: Record<OrderStatus, "neutral" | "brand" | "success" | "warning" | "danger"> = {
  PENDING: "warning",
  CONFIRMED: "brand",
  READY_FOR_PICKUP: "brand",
  OUT_FOR_DELIVERY: "brand",
  COMPLETED: "success",
  CANCELLED: "danger",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const t = useTranslations("orderStatus");
  return <Badge tone={tones[status]}>{t(status)}</Badge>;
}
