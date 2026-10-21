import type { FulfilmentType, OrderActor, OrderStatus } from "@prisma/client";
import { BusinessRuleError } from "../../lib/errors.js";

/**
 * The order lifecycle, in one place.
 *
 *   PENDING ──confirm──▶ CONFIRMED ──mark_ready──▶ READY_FOR_PICKUP ──complete──▶ COMPLETED   (pickup)
 *                                  └─dispatch───▶ OUT_FOR_DELIVERY ──complete──▶ COMPLETED   (delivery)
 *   any non-final status ──cancel──▶ CANCELLED   (customers: only while PENDING)
 *
 * Each transition declares its stock effect, which the service applies in the same transaction:
 * cancelling releases the reservation; completing turns it into a sale and records the cash payment.
 */

export type OrderAction = "CONFIRM" | "MARK_READY" | "DISPATCH" | "COMPLETE" | "CANCEL";
export type StockEffect = "RELEASE" | "CONSUME" | null;

export interface TransitionPlan {
  to: OrderStatus;
  stock: StockEffect;
  markPaid: boolean;
}

interface Rule {
  from: readonly OrderStatus[];
  to: OrderStatus;
  fulfilment?: FulfilmentType;
  actors: readonly OrderActor[];
  stock: StockEffect;
  markPaid: boolean;
}

const STAFF_ONLY = ["STAFF", "SYSTEM"] as const;

const RULES: Record<Exclude<OrderAction, "CANCEL">, Rule[]> = {
  CONFIRM: [{ from: ["PENDING"], to: "CONFIRMED", actors: STAFF_ONLY, stock: null, markPaid: false }],
  MARK_READY: [
    { from: ["CONFIRMED"], to: "READY_FOR_PICKUP", fulfilment: "PICKUP", actors: STAFF_ONLY, stock: null, markPaid: false },
  ],
  DISPATCH: [
    { from: ["CONFIRMED"], to: "OUT_FOR_DELIVERY", fulfilment: "DELIVERY", actors: STAFF_ONLY, stock: null, markPaid: false },
  ],
  COMPLETE: [
    { from: ["READY_FOR_PICKUP"], to: "COMPLETED", fulfilment: "PICKUP", actors: STAFF_ONLY, stock: "CONSUME", markPaid: true },
    { from: ["OUT_FOR_DELIVERY"], to: "COMPLETED", fulfilment: "DELIVERY", actors: STAFF_ONLY, stock: "CONSUME", markPaid: true },
  ],
};

const CANCELLABLE_BY: Record<OrderActor, readonly OrderStatus[]> = {
  CUSTOMER: ["PENDING"],
  STAFF: ["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
  SYSTEM: ["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
};

export const FINAL_STATUSES: readonly OrderStatus[] = ["COMPLETED", "CANCELLED"];

export function planTransition(
  order: { status: OrderStatus; fulfilmentType: FulfilmentType },
  action: OrderAction,
  actor: OrderActor,
): TransitionPlan {
  if (action === "CANCEL") {
    if (!CANCELLABLE_BY[actor].includes(order.status)) throw invalid(order.status, action, actor);
    return { to: "CANCELLED", stock: "RELEASE", markPaid: false };
  }

  const rule = RULES[action].find(
    (candidate) =>
      candidate.from.includes(order.status) &&
      (!candidate.fulfilment || candidate.fulfilment === order.fulfilmentType) &&
      candidate.actors.includes(actor),
  );
  if (!rule) throw invalid(order.status, action, actor);
  return { to: rule.to, stock: rule.stock, markPaid: rule.markPaid };
}

function invalid(status: OrderStatus, action: OrderAction, actor: OrderActor): BusinessRuleError {
  return new BusinessRuleError(`Cannot ${action.toLowerCase().replace("_", " ")} an order that is ${status}`, "INVALID_TRANSITION", {
    status,
    action,
    actor,
  });
}
