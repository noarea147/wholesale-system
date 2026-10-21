import type { Prisma, Promotion } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export class PromotionRepository {
  constructor(private readonly db: Db | Tx) {}

  list(businessId: string): Promise<Promotion[]> {
    return this.db.promotion.findMany({ where: { businessId }, orderBy: { createdAt: "desc" } });
  }

  findById(businessId: string, id: string): Promise<Promotion | null> {
    return this.db.promotion.findFirst({ where: { businessId, id } });
  }

  findByCode(businessId: string, code: string): Promise<Promotion | null> {
    return this.db.promotion.findUnique({ where: { businessId_code: { businessId, code } } });
  }

  create(data: Prisma.PromotionUncheckedCreateInput): Promise<Promotion> {
    return this.db.promotion.create({ data });
  }

  update(businessId: string, id: string, data: Prisma.PromotionUpdateInput): Promise<Promotion> {
    return this.db.promotion.update({ where: { id, businessId }, data });
  }

  /**
   * Takes one redemption if the cap allows. The row stays locked until the transaction ends,
   * so concurrent checkouts with the same code queue up instead of overshooting the cap.
   */
  async redeem(id: string): Promise<boolean> {
    const count = await this.db.$executeRaw`
      UPDATE promotions SET redemptions = redemptions + 1
      WHERE id = ${id}::uuid AND (max_redemptions IS NULL OR redemptions < max_redemptions)`;
    return count === 1;
  }

  /** Gives a redemption back (the order was cancelled). */
  async release(id: string): Promise<void> {
    await this.db.$executeRaw`UPDATE promotions SET redemptions = redemptions - 1 WHERE id = ${id}::uuid AND redemptions > 0`;
  }

  /** Orders this customer already placed with the code (cancelled ones do not count). */
  usesBy(promotionId: string, userId: string): Promise<number> {
    return this.db.order.count({ where: { promotionId, customerUserId: userId, status: { not: "CANCELLED" } } });
  }
}
