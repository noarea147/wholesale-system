// Order-desk rules, kept free of React Native so they can be unit-tested with plain Node.

export type OrderStatus = "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
export type Step = "confirm" | "markReady" | "dispatch" | "complete";
export type Tab = "new" | "active" | "done";

export const TAB_STATUSES: Record<Tab, OrderStatus[]> = {
  new: ["PENDING"],
  active: ["CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
  done: ["COMPLETED", "CANCELLED"],
};

/** The one button that moves this order forward, if any (the API enforces the same rules). */
export function nextStep(order: { status: OrderStatus; fulfilment: { type: "DELIVERY" | "PICKUP" } }): Step | null {
  switch (order.status) {
    case "PENDING":
      return "confirm";
    case "CONFIRMED":
      return order.fulfilment.type === "PICKUP" ? "markReady" : "dispatch";
    case "READY_FOR_PICKUP":
    case "OUT_FOR_DELIVERY":
      return "complete";
    default:
      return null;
  }
}

/** Whole minutes left to confirm (≤ 0: overdue), or null without a deadline. */
export function minutesLeft(confirmBy: string | null, now: number): number | null {
  if (!confirmBy) return null;
  return Math.ceil((new Date(confirmBy).getTime() - now) / 60_000);
}

/** "tel:" link from a phone number as customers type it ("+216 20 123 456"). */
export function telLink(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** Before preparation an order may grow (stock allowing); afterwards quantities can only go down. */
export function canGrow(status: OrderStatus): boolean {
  return status === "PENDING" || status === "CONFIRMED";
}

/** The lines whose quantity changed (0 removes the line), or null when a quantity is not allowed. */
export function amendedLines(
  status: OrderStatus,
  lines: { variantId: string; quantity: number }[],
  wanted: Record<string, number>,
): { variantId: string; quantity: number }[] | null {
  const changed: { variantId: string; quantity: number }[] = [];
  for (const line of lines) {
    const quantity = wanted[line.variantId] ?? line.quantity;
    if (!Number.isInteger(quantity) || quantity < 0 || (quantity > line.quantity && !canGrow(status))) return null;
    if (quantity !== line.quantity) changed.push({ variantId: line.variantId, quantity });
  }
  if (changed.length > 0 && lines.every((line) => (wanted[line.variantId] ?? line.quantity) === 0)) return null; // an order keeps an item
  return changed;
}
