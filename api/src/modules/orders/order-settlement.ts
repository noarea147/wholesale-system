import type { CounterRepository } from "../businesses/counter.repository.js";
import type { InvoiceRepository } from "../invoices/invoice.repository.js";
import type { InvoiceService } from "../invoices/invoice.service.js";
import type { PromotionRepository } from "../promotions/promotion.repository.js";
import { commissionAmount } from "../promotions/promotion-rules.js";
import type { ReferralRepository } from "../referrals/referral.repository.js";
import type { OrderRepository } from "./order.repository.js";

export interface SettlementRepos {
  orders: OrderRepository;
  referrals: ReferralRepository;
  promotions: PromotionRepository;
  invoices: InvoiceRepository;
  counters: CounterRepository;
}

/**
 * Money consequences of an order reaching a final state. Always called inside the transaction
 * that moves the order, so they happen exactly when — and only if — the status change commits.
 *
 *   COMPLETED → the referral partner earns their commission; the invoice is issued.
 *   CANCELLED → the promo redemption is given back.
 */
export class OrderSettlement {
  constructor(private readonly invoices: InvoiceService) {}

  async completed(repos: SettlementRepos, businessId: string, orderId: string, now: Date): Promise<void> {
    const order = await repos.orders.settlementView(businessId, orderId);

    if (order.referralCodeId && order.commissionBps) {
      const amount = commissionAmount(order.subtotal - order.discount, order.commissionBps);
      const referral = await repos.referrals.findById(businessId, order.referralCodeId);
      if (referral && amount > 0) {
        await repos.referrals.addEntry({
          businessId,
          referralCodeId: referral.id,
          partnerUserId: referral.partnerUserId,
          type: "EARNED",
          amount,
          orderId,
        });
      }
    }

    await this.invoices.issue(repos, businessId, orderId, now);
  }

  async cancelled(repos: SettlementRepos, businessId: string, orderId: string): Promise<void> {
    const order = await repos.orders.settlementView(businessId, orderId);
    if (order.promotionId) await repos.promotions.release(order.promotionId);
  }
}
