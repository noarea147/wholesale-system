import type { OrderActor } from "@prisma/client";
import { asDocumentLocale } from "../../lib/locale.js";
import { causeText, historyText, type DispatchCause } from "./dispatch-texts.js";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, NotFoundError } from "../../lib/errors.js";
import type { Logger } from "../../lib/logger.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { InventoryRepository } from "../inventory/inventory.repository.js";
import { StockLedger, type StockLine } from "../inventory/stock-ledger.js";
import type { LocationRepository } from "../locations/location.repository.js";
import type { LocationService } from "../locations/location.service.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import { OrderNotifier } from "../notifications/order-notifier.js";
import type { CheckoutRepository, FulfilmentCandidate } from "../orders/checkout.repository.js";
import { rankForDelivery } from "../orders/fulfilment-router.js";
import type { DispatchSnapshot, OrderRepository } from "../orders/order.repository.js";
import { confirmationDeadline, type OpeningHours } from "./opening-hours.js";

export interface DispatchRepos {
  orders: OrderRepository;
  inventory: InventoryRepository;
  notifications: NotificationRepository;
  checkout: CheckoutRepository;
  locations: LocationRepository;
}

interface Cause extends DispatchCause {
  actor: OrderActor;
  actorUserId: string | null;
}

/**
 * Keeps PENDING orders moving until a location confirms them.
 *
 *   timeout (worker) ─┐
 *   reject (staff)  ──┼─▶ moveOn: next nearest untried location that has everything and reaches
 *                     │           the address → move the reservation there, new deadline;
 *                     │           none left (or a pickup order) → escalate to managers.
 *   reassign (manager) ─▶ moveTo: the chosen location, whatever was tried before.
 *
 * Every move happens in one transaction under the order's row lock: release + reserve,
 * order update, history event and notifications commit together or not at all.
 */
export class DispatchService {
  constructor(
    private readonly transaction: TransactionRunner<DispatchRepos>,
    private readonly orders: OrderRepository,
    private readonly locations: LocationService,
    private readonly logger: Logger,
  ) {}

  /** Worker entry point. Returns how many orders were moved or escalated. */
  async processDue(now = new Date(), limit = 20): Promise<number> {
    let handled = 0;
    for (const due of await this.orders.dueForDispatch(now, limit)) {
      try {
        const moved = await this.transaction(async (repos) => {
          const order = await repos.orders.lockForDispatch(due.businessId, due.id, { skipLocked: true, dueAt: now });
          if (!order) return false; // confirmed, cancelled or taken by another worker meanwhile
          const from = await this.locationName(repos, order);
          await this.moveOn(repos, order, { actor: "SYSTEM", actorUserId: null, reason: { kind: "timeout", location: from } }, now);
          return true;
        });
        if (moved) handled++;
      } catch (error) {
        // e.g. stock taken by a concurrent order: the order stays due and is retried next round.
        this.logger.warn({ err: error, orderId: due.id }, "Dispatch attempt failed; will retry");
      }
    }
    return handled;
  }

  /** A location turns a delivery order down. Pickup orders must be cancelled instead (the customer chose that shop). */
  async reject(tenant: MembershipContext, orderId: string, reason: string): Promise<void> {
    await this.transaction(async (repos) => {
      const order = await this.lockVisible(repos, tenant, orderId);
      if (order.fulfilmentType === "PICKUP") {
        throw new BusinessRuleError("Pickup orders cannot be passed on; cancel it with a reason", "PICKUP_NOT_REROUTABLE");
      }
      const from = await this.locationName(repos, order);
      await this.moveOn(repos, order, { actor: "STAFF", actorUserId: tenant.userId, reason: { kind: "rejected", location: from, text: reason } }, new Date());
    });
  }

  /** A manager sends a pending order to a specific location (e.g. after escalation). */
  async reassign(tenant: MembershipContext, orderId: string, locationId: string): Promise<void> {
    await this.transaction(async (repos) => {
      const order = await this.lockVisible(repos, tenant, orderId);
      if (order.locationId === locationId) {
        throw new BusinessRuleError("The order is already at this location", "SAME_LOCATION");
      }

      const lines = await this.lines(repos, order);
      const [target] = await repos.checkout.locationsWithAllLines(order.businessId, lines, { onlyIds: [locationId] });
      if (!target) {
        throw new BusinessRuleError("That location is inactive, does not sell online, or lacks stock", "LOCATION_UNAVAILABLE");
      }

      const now = new Date();
      const deadline = this.deadlineAt(target, order, now) ?? new Date(now.getTime() + order.orderConfirmationMinutes * 60_000);
      const from = await this.locationName(repos, order);
      await this.moveTo(repos, order, target, lines, deadline, {
        actor: "STAFF",
        actorUserId: tenant.userId,
        reason: { kind: "reassigned", location: from },
      });
    });
  }

  // ─────────────── Moves ───────────────

  private async moveOn(repos: DispatchRepos, order: DispatchSnapshot, cause: Cause, now: Date): Promise<void> {
    if (order.fulfilmentType === "PICKUP" || order.deliveryLatitude === null || order.deliveryLongitude === null) {
      return this.escalate(repos, order, cause, now);
    }

    const lines = await this.lines(repos, order);
    const candidates = await repos.checkout.locationsWithAllLines(order.businessId, lines, {
      excludeIds: order.triedLocationIds,
    });
    const ranked = rankForDelivery(candidates, { latitude: order.deliveryLatitude, longitude: order.deliveryLongitude });

    for (const next of ranked) {
      const deadline = this.deadlineAt(next, order, now);
      if (deadline) return this.moveTo(repos, order, next, lines, deadline, cause);
    }
    return this.escalate(repos, order, { ...cause, noOther: true }, now);
  }

  private async moveTo(
    repos: DispatchRepos,
    order: DispatchSnapshot,
    target: FulfilmentCandidate,
    lines: StockLine[],
    deadline: Date,
    cause: Cause,
  ): Promise<void> {
    const ledger = new StockLedger(repos.inventory, { businessId: order.businessId, actorUserId: cause.actorUserId });
    const reference = { referenceType: "ORDER", referenceId: order.id };
    await ledger.release(order.locationId, lines, reference);
    await ledger.reserve(target.id, lines, reference);

    const from = await this.locationName(repos, order);
    await repos.orders.updateDispatch(order.businessId, order.id, {
      locationId: target.id,
      triedLocationIds: [...new Set([...order.triedLocationIds, target.id])],
      rerouteCount: order.rerouteCount + 1,
      confirmDeadline: deadline,
      escalatedAt: null,
    });
    await this.recordEvent(repos, order, cause, historyText(cause, asDocumentLocale(order.businessLocale), { movedTo: target.name }));

    const notifier = new OrderNotifier(repos.notifications);
    await notifier.assigned(order, target);
    await notifier.rerouted(order, from, target.name, (locale) => causeText(cause, locale));
  }

  private async escalate(repos: DispatchRepos, order: DispatchSnapshot, cause: Cause, now: Date): Promise<void> {
    await repos.orders.updateDispatch(order.businessId, order.id, { confirmDeadline: null, escalatedAt: now });
    await this.recordEvent(repos, order, cause, historyText(cause, asDocumentLocale(order.businessLocale), "escalated"));
    await new OrderNotifier(repos.notifications).escalated(order, (locale) => causeText(cause, locale));
  }

  // ─────────────── Helpers ───────────────

  /** Locks a PENDING order the caller may act on (staff: only at their locations). */
  private async lockVisible(repos: DispatchRepos, tenant: MembershipContext, orderId: string): Promise<DispatchSnapshot> {
    const order = await repos.orders.lockForDispatch(tenant.businessId, orderId);
    const allowed = await this.locations.accessibleIds(tenant);
    if (!order || (allowed && !allowed.includes(order.locationId))) throw new NotFoundError("Order");
    if (order.status !== "PENDING") {
      throw new BusinessRuleError(`Only pending orders can be moved; this one is ${order.status}`, "INVALID_TRANSITION");
    }
    return order;
  }

  private deadlineAt(location: FulfilmentCandidate, order: DispatchSnapshot, now: Date): Date | null {
    return confirmationDeadline(location.openingHours as OpeningHours | null, order.timezone, now, order.orderConfirmationMinutes);
  }

  private async lines(repos: DispatchRepos, order: DispatchSnapshot): Promise<StockLine[]> {
    return (await repos.orders.lines(order.businessId, order.id)).map(({ variantId, quantity }) => ({ variantId, quantity }));
  }

  private async locationName(repos: DispatchRepos, order: DispatchSnapshot): Promise<string> {
    return (await repos.locations.findById(order.businessId, order.locationId))?.name ?? "The location";
  }

  private recordEvent(repos: DispatchRepos, order: DispatchSnapshot, cause: Cause, note: string): Promise<void> {
    return repos.orders.addEvent({
      businessId: order.businessId,
      orderId: order.id,
      fromStatus: "PENDING",
      toStatus: "PENDING",
      actor: cause.actor,
      actorUserId: cause.actorUserId,
      note,
    });
  }
}
