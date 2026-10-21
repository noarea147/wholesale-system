import type { OrderStatus } from "@prisma/client";
import { asLocale, type Locale } from "../../lib/locale.js";
import { formatMoneyIn } from "../../lib/money.js";
import { NOTIFICATION_TEXTS } from "./notification-texts.js";
import type { NotificationLink, NotificationRepository } from "./notification.repository.js";

export interface OrderSummary {
  id: string;
  businessId: string;
  number: number;
  total: number;
  currency: string;
  customerUserId: string | null;
  /** The customer's language (orders.locale). */
  locale: string;
}

type Recipient = { userId: string; locale: string };
type StaffText = (texts: (typeof NOTIFICATION_TEXTS)["en"], locale: Locale) => { title: string; body: string };

/**
 * Turns order events into notifications, each in its recipient's language. Always called with a
 * repository bound to the transaction that changes the order, so the notification exists if and
 * only if the change does.
 */
export class OrderNotifier {
  constructor(private readonly notifications: NotificationRepository) {}

  async assigned(order: OrderSummary, location: { id: string; name: string }): Promise<void> {
    const recipients = await this.notifications.recipientsForLocation(order.businessId, location.id);
    await this.toAll(recipients, order, "ORDER_ASSIGNED", { locationId: location.id }, (t, locale) =>
      t.orderAssigned(order.number, location.name, formatMoneyIn(locale, order.total, order.currency)),
    );
  }

  /** `reason` is written in each manager's language. */
  async rerouted(order: OrderSummary, from: string, to: string, reason: (locale: Locale) => string): Promise<void> {
    await this.toAll(await this.notifications.managers(order.businessId), order, "ORDER_REROUTED", {}, (t, locale) => t.orderRerouted(order.number, from, to, reason(locale)));
  }

  async escalated(order: OrderSummary, reason: (locale: Locale) => string): Promise<void> {
    await this.toAll(await this.notifications.managers(order.businessId), order, "ORDER_ESCALATED", {}, (t, locale) => t.orderEscalated(order.number, reason(locale)));
  }

  /** Signed-in customers get an in-app update. (Guests follow their order link.) */
  async statusChanged(order: OrderSummary, status: OrderStatus, shopName: string): Promise<void> {
    const t = NOTIFICATION_TEXTS[asLocale(order.locale)];
    const text = t.status[status];
    if (!order.customerUserId || !text) return;
    await this.notifications.createMany([
      {
        userId: order.customerUserId,
        businessId: order.businessId,
        type: "ORDER_STATUS_CHANGED",
        ...t.orderStatus(shopName, order.number, text),
        data: { orderId: order.id, status },
      },
    ]);
  }

  /** Signed-in customers: the shop changed their order's quantities. */
  async amended(order: OrderSummary, shopName: string, reason: string): Promise<void> {
    if (!order.customerUserId) return;
    await this.notifications.createMany([
      {
        userId: order.customerUserId,
        businessId: order.businessId,
        type: "ORDER_AMENDED",
        ...NOTIFICATION_TEXTS[asLocale(order.locale)].orderAmended(shopName, order.number, reason),
        data: { orderId: order.id },
      },
    ]);
  }

  private async toAll(
    recipients: Recipient[],
    order: OrderSummary,
    type: "ORDER_ASSIGNED" | "ORDER_REROUTED" | "ORDER_ESCALATED",
    data: NotificationLink,
    text: StaffText,
  ): Promise<void> {
    await this.notifications.createMany(
      recipients.map(({ userId, locale }) => ({
        userId,
        businessId: order.businessId,
        type,
        ...text(NOTIFICATION_TEXTS[asLocale(locale)], asLocale(locale)),
        data: { orderId: order.id, businessId: order.businessId, ...data },
      })),
    );
  }
}
