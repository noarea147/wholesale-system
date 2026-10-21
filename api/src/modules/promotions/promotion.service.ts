import type { Promotion } from "@prisma/client";
import type { z } from "zod";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { money } from "../../lib/money.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { PromotionRepository } from "./promotion.repository.js";
import { normalizeCode } from "./promotion-rules.js";
import type { createPromotionSchema, updatePromotionSchema } from "./promotion.schemas.js";

export type PromotionRepos = { promotions: PromotionRepository; audit: AuditRepository };

export function toPromotionDto(promotion: Promotion, currency: string) {
  return {
    id: promotion.id,
    code: promotion.code,
    kind: promotion.kind,
    value: promotion.kind === "PERCENT" ? { percentBps: promotion.value } : { amount: money(promotion.value, currency) },
    minSubtotal: promotion.minSubtotal === null ? null : money(promotion.minSubtotal, currency),
    startsAt: promotion.startsAt?.toISOString() ?? null,
    endsAt: promotion.endsAt?.toISOString() ?? null,
    maxRedemptions: promotion.maxRedemptions,
    redemptions: promotion.redemptions,
    oncePerCustomer: promotion.oncePerCustomer,
    status: promotion.status,
  };
}

/**
 * Managing promo codes. Applying them happens at checkout (`promotionDiscount`), where the
 * redemption is taken atomically. Terms that affect money (kind, value, minimum) are fixed once
 * created: to change them, disable the code and create a new one, so past orders stay explainable.
 */
export class PromotionService {
  constructor(
    private readonly repos: PromotionRepos,
    private readonly transaction: TransactionRunner<PromotionRepos>,
  ) {}

  async list(tenant: MembershipContext) {
    return (await this.repos.promotions.list(tenant.businessId)).map((p) => toPromotionDto(p, tenant.currency));
  }

  async create(tenant: MembershipContext, input: z.infer<typeof createPromotionSchema>) {
    const code = normalizeCode(input.code);
    if (await this.repos.promotions.findByCode(tenant.businessId, code)) {
      throw new ConflictError("This promo code already exists", "CODE_TAKEN");
    }
    return this.transaction(async ({ promotions, audit }) => {
      const promotion = await promotions.create({
        businessId: tenant.businessId,
        code,
        kind: input.kind,
        value: input.value,
        minSubtotal: input.minSubtotal ?? null,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        maxRedemptions: input.maxRedemptions ?? null,
        oncePerCustomer: input.oncePerCustomer ?? false,
      });
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "promotion.created",
        targetType: "promotion",
        targetId: promotion.id,
        data: { code, kind: input.kind, value: input.value },
      });
      return toPromotionDto(promotion, tenant.currency);
    });
  }

  async update(tenant: MembershipContext, promotionId: string, input: z.infer<typeof updatePromotionSchema>) {
    const current = await this.repos.promotions.findById(tenant.businessId, promotionId);
    if (!current) throw new NotFoundError("Promotion");
    if (input.maxRedemptions && input.maxRedemptions < current.redemptions) {
      throw new BusinessRuleError(`Already redeemed ${current.redemptions} times`, "BELOW_REDEMPTIONS");
    }
    return this.transaction(async ({ promotions, audit }) => {
      const promotion = await promotions.update(tenant.businessId, promotionId, input);
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "promotion.updated",
        targetType: "promotion",
        targetId: promotionId,
        data: { changes: { ...input, endsAt: input.endsAt?.toISOString() ?? input.endsAt } },
      });
      return toPromotionDto(promotion, tenant.currency);
    });
  }
}
