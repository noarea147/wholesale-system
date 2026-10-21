import type { TransactionRunner } from "../../lib/transaction.js";
import { asLocale } from "../../lib/locale.js";
import type { Logger } from "../../lib/logger.js";
import { NOTIFICATION_TEXTS } from "../notifications/notification-texts.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import type { LowStockRepository } from "./low-stock.repository.js";

interface LowStockRepos {
  lowStock: LowStockRepository;
  notifications: NotificationRepository;
}

/**
 * Worker job: tells the people of a location when an item reaches its reorder level — once,
 * until it is restocked above the level (then it can alert again).
 */
export class LowStockService {
  constructor(
    private readonly lowStock: LowStockRepository,
    private readonly transaction: TransactionRunner<LowStockRepos>,
    private readonly logger: Logger,
  ) {}

  async check(): Promise<number> {
    await this.lowStock.resolveRecovered();
    let opened = 0;
    for (const item of await this.lowStock.newlyLow(200)) {
      try {
        const alerted = await this.transaction(async ({ lowStock, notifications }) => {
          if (!(await lowStock.open(item))) return false;
          const recipients = await notifications.recipientsForLocation(item.businessId, item.locationId);
          await notifications.createMany(
            recipients.map(({ userId, locale }) => ({
              userId,
              businessId: item.businessId,
              type: "LOW_STOCK" as const,
              ...NOTIFICATION_TEXTS[asLocale(locale)].lowStock(`${item.productName} — ${item.variantName}`, item.locationName, item.available),
              data: { businessId: item.businessId, locationId: item.locationId, variantId: item.variantId },
            })),
          );
          return true;
        });
        if (alerted) opened++;
      } catch (error) {
        this.logger.warn({ err: error, item }, "Low-stock alert failed; will retry");
      }
    }
    return opened;
  }
}
