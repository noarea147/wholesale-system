import { money, type Money } from "../../lib/money.js";
import type { OrderWithDetails } from "./order.repository.js";

function lines(order: OrderWithDetails) {
  return order.lines.map((line) => ({
    variantId: line.variantId,
    sku: line.sku,
    productName: line.productName,
    variantName: line.variantName,
    quantity: line.quantity,
    unitPrice: money(line.unitPrice, order.currency),
    retailUnitPrice: money(line.retailUnitPrice, order.currency),
    lineTotal: money(line.lineTotal, order.currency),
  }));
}

interface AmendedSide {
  total: number;
  lines: { variantId: string; sku: string; productName: string; variantName: string; quantity: number }[];
}

/** Changes made by the business after checkout: when, why, total before and after, and per item. */
function amendments(order: OrderWithDetails) {
  return order.amendments.map((amendment) => {
    const before = amendment.before as unknown as AmendedSide; // written only by OrderAmendmentService
    const after = amendment.after as unknown as AmendedSide;
    return {
      at: amendment.createdAt.toISOString(),
      reason: amendment.reason,
      totalBefore: money(before.total, order.currency),
      totalAfter: money(after.total, order.currency),
      changes: before.lines
        .map((line) => ({ ...line, from: line.quantity, to: after.lines.find((l) => l.variantId === line.variantId)?.quantity ?? 0 }))
        .filter((line) => line.from !== line.to)
        .sort((a, b) => a.sku.localeCompare(b.sku))
        .map(({ variantId, sku, productName, variantName, from, to }) => ({ variantId, sku, productName, variantName, from, to })),
    };
  });
}

function common(order: OrderWithDetails) {
  return {
    id: order.id,
    number: order.number,
    shop: order.business,
    status: order.status,
    fulfilment: {
      type: order.fulfilmentType,
      location: {
        name: order.location.name,
        address: order.location.addressLine,
        city: order.location.city,
        phone: order.location.phone,
      },
      deliveryAddress:
        order.fulfilmentType === "DELIVERY" ? { address: order.deliveryAddress, city: order.deliveryCity } : null,
    },
    payment: { method: order.paymentMethod, status: order.paymentStatus },
    pricing: order.pricingMode,
    lines: lines(order),
    subtotal: money(order.subtotal, order.currency),
    discount: money(order.discount, order.currency),
    deliveryFee: money(order.deliveryFee, order.currency),
    total: money(order.total, order.currency) satisfies Money,
    contact: { name: order.contactName, phone: order.contactPhone, email: order.contactEmail },
    note: order.customerNote,
    cancelReason: order.cancelReason,
    amendments: amendments(order),
    /** Refunds for returned goods (credit notes), downloadable as PDF. */
    creditNotes: order.creditNotes.map((note) => ({
      id: note.id,
      number: note.number,
      issuedAt: note.issuedAt.toISOString(),
      total: money((note.totals as { totalInclVat: number }).totalInclVat, note.currency),
    })),
    createdAt: order.createdAt.toISOString(),
  };
}

/** What the customer (signed-in or guest) sees: no staff identities, no internal notes. */
export function toCustomerOrderDto(order: OrderWithDetails) {
  return {
    ...common(order),
    history: order.events.map((event) => ({ status: event.toStatus, at: event.createdAt.toISOString() })),
  };
}

/** What the business sees. */
export function toStaffOrderDto(order: OrderWithDetails) {
  return {
    ...common(order),
    locationId: order.locationId,
    customerUserId: order.customerUserId,
    dispatch: {
      confirmBy: order.confirmDeadline?.toISOString() ?? null,
      rerouteCount: order.rerouteCount,
      escalated: order.escalatedAt !== null && order.status === "PENDING",
    },
    deliveryCoordinates:
      order.deliveryLatitude === null || order.deliveryLongitude === null
        ? null
        : { latitude: order.deliveryLatitude, longitude: order.deliveryLongitude },
    history: order.events.map((event) => ({
      from: event.fromStatus,
      to: event.toStatus,
      actor: event.actor,
      actorUserId: event.actorUserId,
      note: event.note,
      at: event.createdAt.toISOString(),
    })),
  };
}

export type CustomerOrderDto = ReturnType<typeof toCustomerOrderDto>;
export type StaffOrderDto = ReturnType<typeof toStaffOrderDto>;
