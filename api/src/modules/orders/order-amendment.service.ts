import type { OrderLine } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, NotFoundError } from "../../lib/errors.js";
import { asLocale } from "../../lib/locale.js";
import { formatMoneyIn } from "../../lib/money.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { InventoryRepository } from "../inventory/inventory.repository.js";
import { StockLedger } from "../inventory/stock-ledger.js";
import type { LocationService } from "../locations/location.service.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { orderAmendedMessage } from "../mail/templates.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import { OrderNotifier } from "../notifications/order-notifier.js";
import { discountAmount } from "../promotions/promotion-rules.js";
import type { PromotionRepository } from "../promotions/promotion.repository.js";
import type { OrderAccessTokens } from "./order-access.js";
import type { OrderRepository } from "./order.repository.js";

export interface AmendmentRepos {
  orders: OrderRepository;
  inventory: InventoryRepository;
  promotions: PromotionRepository;
  notifications: NotificationRepository;
  emails: EmailOutboxRepository;
  audit: AuditRepository;
}

/** Before preparation, quantities may go up (stock allowing); until delivery, only down. */
const CAN_GROW = new Set(["PENDING", "CONFIRMED"]);
const OPEN = new Set(["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"]);

type LineSnapshot = Pick<OrderLine, "variantId" | "sku" | "productName" | "variantName" | "quantity">;
const snapshot = (lines: LineSnapshot[]) =>
  lines.map(({ variantId, sku, productName, variantName, quantity }) => ({ variantId, sku, productName, variantName, quantity }));

/**
 * Changes the quantities of an open order: an item refused at the door, one more bottle asked
 * on the phone. Unit prices stay as charged at checkout; the promotion is re-applied to the new
 * goods; the delivery fee does not change. Stock reservations follow. Every amendment is recorded
 * (append-only) with the amounts before and after, audited, and the customer is told.
 */
export class OrderAmendmentService {
  constructor(
    private readonly transaction: TransactionRunner<AmendmentRepos>,
    private readonly locations: LocationService,
    private readonly accessTokens: OrderAccessTokens,
    private readonly emails: EmailDeliveryService,
    private readonly appUrl: string,
  ) {}

  async amend(tenant: MembershipContext, orderId: string, input: { lines: { variantId: string; quantity: number }[]; reason: string }): Promise<void> {
    const { businessId } = tenant;
    const emailIds = await this.transaction(async ({ orders, inventory, promotions, notifications, emails, audit }) => {
      const order = await orders.lockForAmendment(businessId, orderId);
      if (!order) throw new NotFoundError("Order");
      await this.locations.assertAccess(tenant, order.locationId);
      if (!OPEN.has(order.status)) throw new BusinessRuleError("Completed or cancelled orders cannot be changed", "ORDER_CLOSED");

      const lines = await orders.lines(businessId, orderId);
      const wanted = new Map(input.lines.map((line) => [line.variantId, line.quantity]));
      for (const variantId of wanted.keys()) {
        if (!lines.some((line) => line.variantId === variantId)) {
          throw new BusinessRuleError("This item is not in the order", "LINE_NOT_IN_ORDER", { variantId });
        }
      }
      const changes = lines
        .map((line) => ({ line, quantity: wanted.get(line.variantId) ?? line.quantity }))
        .filter(({ line, quantity }) => quantity !== line.quantity);
      if (changes.length === 0) throw new BusinessRuleError("Nothing changes", "NOTHING_CHANGED");
      if (changes.some(({ line, quantity }) => quantity > line.quantity) && !CAN_GROW.has(order.status)) {
        throw new BusinessRuleError("The order is already prepared: quantities can only go down", "ORDER_ALREADY_PREPARED");
      }
      const remaining = lines.map((line) => wanted.get(line.variantId) ?? line.quantity);
      if (remaining.every((quantity) => quantity === 0)) {
        throw new BusinessRuleError("Removing every item: cancel the order instead", "ORDER_WOULD_BE_EMPTY");
      }

      // Stock first: an increase fails here if the location cannot supply it.
      const ledger = new StockLedger(inventory, { businessId, actorUserId: tenant.userId });
      const reference = { referenceType: "ORDER", referenceId: orderId };
      const more = changes.filter(({ line, quantity }) => quantity > line.quantity).map(({ line, quantity }) => ({ variantId: line.variantId, quantity: quantity - line.quantity }));
      const fewer = changes.filter(({ line, quantity }) => quantity < line.quantity).map(({ line, quantity }) => ({ variantId: line.variantId, quantity: line.quantity - quantity }));
      if (more.length) await ledger.reserve(order.locationId, more, reference);
      if (fewer.length) await ledger.release(order.locationId, fewer, reference);

      const subtotal = lines.reduce((sum, line, i) => sum + line.unitPrice * remaining[i]!, 0);
      const promotion = order.promotionId ? await promotions.findById(businessId, order.promotionId) : null;
      const discount = promotion ? discountAmount(promotion, subtotal) : 0;
      const total = subtotal - discount + order.deliveryFee;

      await orders.beginAmendment();
      for (const { line, quantity } of changes) {
        if (quantity === 0) await orders.removeLine(businessId, line.id);
        else await orders.setLineQuantity(businessId, line.id, quantity, line.unitPrice);
      }
      await orders.setAmounts(businessId, orderId, { subtotal, discount, total });
      const after = lines.map((line, i) => ({ ...line, quantity: remaining[i]! })).filter((line) => line.quantity > 0);
      await orders.addAmendment({
        businessId,
        orderId,
        actorUserId: tenant.userId,
        reason: input.reason,
        before: { subtotal: order.subtotal, discount: order.discount, total: order.total, lines: snapshot(lines) },
        after: { subtotal, discount, total, lines: snapshot(after) },
      });
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "order.amended",
        targetType: "order",
        targetId: orderId,
        data: { reason: input.reason, totalBefore: order.total, totalAfter: total },
      });

      // The customer hears about it in their language.
      const summary = await orders.summary(businessId, orderId);
      const locale = asLocale(summary.locale);
      await new OrderNotifier(notifications).amended(summary, summary.business.name, input.reason);
      if (!summary.contactEmail) return [];
      const url = `${this.appUrl}/shops/${summary.business.slug}/orders/${orderId}?token=${this.accessTokens.issue(orderId)}`;
      const message = orderAmendedMessage(
        locale,
        summary.contactEmail,
        { shopName: summary.business.name, number: summary.number, contactName: summary.contactName, total: formatMoneyIn(locale, total, summary.currency), reason: input.reason },
        url,
      );
      return [await emails.enqueue(message)];
    });
    await this.emails.deliverNow(emailIds);
  }
}
