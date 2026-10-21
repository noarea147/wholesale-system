import type { PriceListStatus } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { ConflictError, NotFoundError } from "../../lib/errors.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { VariantRepository } from "../catalog/products/variant.repository.js";
import type { PriceListRepository } from "./price-list.repository.js";
import {
  toEntryDtos,
  toPriceListDto,
  type PriceListDto,
  type PriceListEntryDto,
} from "./price-list.dto.js";
import type { PriceTier } from "./price-resolver.js";
import type { AuditRepository } from "../audit/audit.repository.js";

export interface PricingRepos {
  priceLists: PriceListRepository;
  variants: VariantRepository;
  audit: AuditRepository;
}

export class PriceListService {
  constructor(
    private readonly repos: PricingRepos,
    private readonly transaction: TransactionRunner<PricingRepos>,
  ) {}

  async list(businessId: string): Promise<PriceListDto[]> {
    return (await this.repos.priceLists.list(businessId)).map(toPriceListDto);
  }

  async create(businessId: string, name: string, minOrderAmount: number | null = null): Promise<PriceListDto> {
    await this.assertNameFree(businessId, name);
    return toPriceListDto(await this.repos.priceLists.create(businessId, name, minOrderAmount));
  }

  /** Archiving keeps assignments but stops the list from applying: those customers pay retail. */
  async update(
    tenant: MembershipContext,
    priceListId: string,
    input: { name?: string; status?: PriceListStatus; minOrderAmount?: number | null },
  ) {
    const { businessId } = tenant;
    await this.findOrThrow(businessId, priceListId);
    if (input.name) await this.assertNameFree(businessId, input.name, priceListId);
    return this.transaction(async ({ priceLists, audit }) => {
      const updated = await priceLists.update(businessId, priceListId, input);
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "price_list.updated",
        targetType: "price_list",
        targetId: priceListId,
        data: { changes: input },
      });
      return toPriceListDto(updated);
    });
  }

  async get(tenant: MembershipContext, priceListId: string): Promise<PriceListDto & { entries: PriceListEntryDto[] }> {
    const priceList = await this.findOrThrow(tenant.businessId, priceListId);
    const entries = await this.repos.priceLists.entries(tenant.businessId, priceListId);
    return { ...toPriceListDto(priceList), entries: toEntryDtos(entries, tenant.currency) };
  }

  async setTiers(tenant: MembershipContext, priceListId: string, variantId: string, tiers: PriceTier[]) {
    const { businessId } = tenant;
    await this.findOrThrow(businessId, priceListId);
    if (!(await this.repos.variants.findById(businessId, variantId))) throw new NotFoundError("Variant");

    const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);
    await this.transaction(async ({ priceLists, audit }) => {
      await priceLists.replaceTiers(businessId, priceListId, variantId, sorted);
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "price_list.tiers_set",
        targetType: "price_list",
        targetId: priceListId,
        data: { variantId, tiers: sorted.map((tier) => ({ ...tier })) },
      });
    });
    return this.get(tenant, priceListId);
  }

  private async findOrThrow(businessId: string, priceListId: string) {
    const priceList = await this.repos.priceLists.findById(businessId, priceListId);
    if (!priceList) throw new NotFoundError("Price list");
    return priceList;
  }

  private async assertNameFree(businessId: string, name: string, exceptId?: string): Promise<void> {
    if (await this.repos.priceLists.nameExists(businessId, name, exceptId)) {
      throw new ConflictError("A price list with this name already exists", "NAME_TAKEN");
    }
  }
}
