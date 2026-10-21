import type { OrderActor, OrderStatus } from "@prisma/client";
import { asLocale } from "../../lib/locale.js";
import type { MembershipContext } from "../../http/types.js";
import { NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { InventoryRepository } from "../inventory/inventory.repository.js";
import { StockLedger } from "../inventory/stock-ledger.js";
import type { LocationService } from "../locations/location.service.js";
import type { CheckoutRepository } from "./checkout.repository.js";
import type { OrderAccessTokens } from "./order-access.js";
import type { OrderRepository, OrderWithDetails } from "./order.repository.js";
import { toCustomerOrderDto, toStaffOrderDto } from "./order.dto.js";
import { planTransition, type OrderAction } from "./order-state.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import { OrderNotifier } from "../notifications/order-notifier.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { orderStatusMessage } from "../mail/templates.js";
import type { OrderSettlement, SettlementRepos } from "./order-settlement.js";

export interface OrderRepos extends SettlementRepos {
  orders: OrderRepository;
  inventory: InventoryRepository;
  notifications: NotificationRepository;
  emails: EmailOutboxRepository;
}

interface Actor {
  type: OrderActor;
  userId: string | null;
}

/**
 * Reading orders and moving them through their lifecycle.
 * Three audiences, one transition path:
 *   - staff of the business (scoped to their locations),
 *   - the signed-in customer who placed it,
 *   - a guest holding the order's access token.
 */
export class OrderService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly transaction: TransactionRunner<OrderRepos>,
    private readonly locations: LocationService,
    private readonly checkout: CheckoutRepository,
    private readonly accessTokens: OrderAccessTokens,
    private readonly emails: EmailDeliveryService,
    private readonly appUrl: string,
    private readonly settlement: OrderSettlement,
  ) {}

  // ─────────────── Business staff ───────────────

  async listForBusiness(tenant: MembershipContext, query: PageQuery & { status?: OrderStatus; locationId?: string }) {
    const { cursor, limit, status, locationId } = query;
    let locationIds: string[] | undefined;
    if (locationId) {
      await this.locations.assertAccess(tenant, locationId);
      locationIds = [locationId];
    } else {
      locationIds = (await this.locations.accessibleIds(tenant)) ?? undefined;
    }
    const page = await this.orders.list(tenant.businessId, { status, locationIds }, { cursor, limit });
    return mapPage(page, toStaffOrderDto);
  }

  async getForBusiness(tenant: MembershipContext, orderId: string) {
    return toStaffOrderDto(await this.findForStaff(tenant, orderId));
  }

  async actAsStaff(tenant: MembershipContext, orderId: string, action: OrderAction, note: string | null) {
    await this.findForStaff(tenant, orderId);
    await this.transition(tenant.businessId, orderId, action, { type: "STAFF", userId: tenant.userId }, note);
    return this.getForBusiness(tenant, orderId);
  }

  // ─────────────── Signed-in customer ───────────────

  async listMine(userId: string, page: PageQuery) {
    return mapPage(await this.orders.listForCustomer(userId, page), toCustomerOrderDto);
  }

  async getMine(userId: string, orderId: string) {
    return toCustomerOrderDto(await this.findMine(userId, orderId));
  }

  async cancelMine(userId: string, orderId: string, reason: string | null) {
    const order = await this.findMine(userId, orderId);
    await this.transition(order.businessId, orderId, "CANCEL", { type: "CUSTOMER", userId }, reason);
    return this.getMine(userId, orderId);
  }

  // ─────────────── Guest with an order link ───────────────

  async getAsGuest(shopSlug: string, orderId: string, token: string) {
    return toCustomerOrderDto(await this.findWithToken(shopSlug, orderId, token));
  }

  async cancelAsGuest(shopSlug: string, orderId: string, token: string, reason: string | null) {
    const order = await this.findWithToken(shopSlug, orderId, token);
    await this.transition(order.businessId, orderId, "CANCEL", { type: "CUSTOMER", userId: null }, reason);
    return this.getAsGuest(shopSlug, orderId, token);
  }

  // ─────────────── The one transition path ───────────────

  /**
   * Locks the order, asks the state machine whether the move is allowed, applies its stock
   * effect, updates the status and appends the history event — all in one transaction.
   */
  private async transition(businessId: string, orderId: string, action: OrderAction, actor: Actor, note: string | null) {
    const emailIds = await this.transaction(async (repos) => {
      const { orders, inventory, notifications, emails } = repos;
      const current = await orders.lock(businessId, orderId);
      if (!current) throw new NotFoundError("Order");

      const plan = planTransition(current, action, actor.type);

      if (plan.stock) {
        const lines = (await orders.lines(businessId, orderId)).map(({ variantId, quantity }) => ({ variantId, quantity }));
        const ledger = new StockLedger(inventory, { businessId, actorUserId: actor.userId });
        const reference = { referenceType: "ORDER", referenceId: orderId };
        if (plan.stock === "RELEASE") await ledger.release(current.locationId, lines, reference);
        else await ledger.consumeReserved(current.locationId, lines, reference);
      }

      await orders.updateStatus(businessId, orderId, {
        status: plan.to,
        confirmDeadline: null, // every transition leaves PENDING: dispatch no longer applies
        ...(plan.markPaid ? { paymentStatus: "PAID" as const } : {}),
        ...(action === "CANCEL" ? { cancelReason: note } : {}),
      });
      await orders.addEvent({
        businessId,
        orderId,
        fromStatus: current.status,
        toStatus: plan.to,
        actor: actor.type,
        actorUserId: actor.userId,
        note,
      });

      if (plan.to === "COMPLETED") await this.settlement.completed(repos, businessId, orderId, new Date());
      if (plan.to === "CANCELLED") await this.settlement.cancelled(repos, businessId, orderId);

      // The customer is told about changes made by the shop (not about their own cancellation).
      if (actor.type === "CUSTOMER") return [];
      const summary = await orders.summary(businessId, orderId);
      await new OrderNotifier(notifications).statusChanged(summary, plan.to, summary.business.name);
      if (!summary.contactEmail) return [];

      const url = `${this.appUrl}/shops/${summary.business.slug}/orders/${orderId}?token=${this.accessTokens.issue(orderId)}`;
      const message = orderStatusMessage(
        asLocale(summary.locale),
        summary.contactEmail,
        {
          shopName: summary.business.name,
          number: summary.number,
          contactName: summary.contactName,
          status: plan.to,
          cancelReason: action === "CANCEL" ? note : null,
        },
        url,
      );
      return [await emails.enqueue(message)];
    });
    await this.emails.deliverNow(emailIds);
  }

  // ─────────────── Access (also used by invoice downloads) ───────────────

  async customerOrderRef(userId: string, orderId: string): Promise<{ businessId: string; orderId: string }> {
    const order = await this.findMine(userId, orderId);
    return { businessId: order.businessId, orderId };
  }

  async guestOrderRef(shopSlug: string, orderId: string, token: string): Promise<{ businessId: string; orderId: string }> {
    const order = await this.findWithToken(shopSlug, orderId, token);
    return { businessId: order.businessId, orderId };
  }

  /** Staff only see orders of locations they can access. Everything else is a 404. */
  private async findForStaff(tenant: MembershipContext, orderId: string): Promise<OrderWithDetails> {
    const order = await this.orders.findById(tenant.businessId, orderId);
    if (!order) throw new NotFoundError("Order");
    const allowed = await this.locations.accessibleIds(tenant);
    if (allowed && !allowed.includes(order.locationId)) throw new NotFoundError("Order");
    return order;
  }

  private async findMine(userId: string, orderId: string): Promise<OrderWithDetails> {
    const order = await this.orders.findForCustomer(userId, orderId);
    if (!order) throw new NotFoundError("Order");
    return order;
  }

  /** A wrong token looks exactly like a missing order, so order IDs cannot be probed. */
  private async findWithToken(shopSlug: string, orderId: string, token: string): Promise<OrderWithDetails> {
    const shop = await this.checkout.shop(shopSlug);
    const order = shop ? await this.orders.findById(shop.id, orderId) : null;
    if (!order || !this.accessTokens.verify(orderId, token)) throw new NotFoundError("Order");
    return order;
  }
}
