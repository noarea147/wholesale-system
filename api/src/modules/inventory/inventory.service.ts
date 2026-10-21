import type { StockMovementType } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { VariantRepository } from "../catalog/products/variant.repository.js";
import type { LocationService } from "../locations/location.service.js";
import type { InventoryRepository } from "./inventory.repository.js";
import { toLocationStockDto, toMovementDto, toVariantStockDto } from "./inventory.dto.js";
import { StockLedger, type StockLine } from "./stock-ledger.js";

export interface InventoryRepos {
  inventory: InventoryRepository;
  variants: VariantRepository;
}

type AdjustReason = "STOCK_COUNT" | "DAMAGED" | "LOST" | "FOUND" | "OTHER";

export class InventoryService {
  constructor(
    private readonly repos: InventoryRepos,
    private readonly transaction: TransactionRunner<InventoryRepos>,
    private readonly locations: LocationService,
  ) {}

  // ─────────────── Reads ───────────────

  async stockAtLocation(tenant: MembershipContext, locationId: string, query: PageQuery & { q?: string }) {
    await this.locations.assertAccess(tenant, locationId);
    const { cursor, limit, q } = query;
    const page = await this.repos.inventory.levelsAtLocation(tenant.businessId, locationId, { q }, { cursor, limit });
    return mapPage(page, toLocationStockDto);
  }

  /** Where is this variant? Staff only see their own locations. */
  async stockForVariant(tenant: MembershipContext, variantId: string) {
    if (!(await this.repos.variants.findById(tenant.businessId, variantId))) throw new NotFoundError("Variant");
    const allowed = await this.locations.accessibleIds(tenant);
    const levels = await this.repos.inventory.levelsForVariant(tenant.businessId, variantId, allowed);
    return toVariantStockDto(variantId, levels);
  }

  async movements(
    tenant: MembershipContext,
    query: PageQuery & { locationId?: string; variantId?: string; type?: StockMovementType },
  ) {
    const { cursor, limit, locationId, ...filters } = query;
    let locationIds: string[] | undefined;
    if (locationId) {
      await this.locations.assertAccess(tenant, locationId);
      locationIds = [locationId];
    } else {
      locationIds = (await this.locations.accessibleIds(tenant)) ?? undefined;
    }
    const page = await this.repos.inventory.movements(tenant.businessId, { ...filters, locationIds }, { cursor, limit });
    return mapPage(page, toMovementDto);
  }

  // ─────────────── Writes ───────────────

  /** Goods arrive from a supplier. Staff may receive at their own locations. */
  async receive(
    tenant: MembershipContext,
    locationId: string,
    lines: StockLine[],
    meta: { reference?: string; note?: string },
  ): Promise<void> {
    const location = await this.locations.assertAccess(tenant, locationId);
    if (location.status !== "ACTIVE") throw this.inactive();
    await this.assertVariants(tenant.businessId, lines.map((line) => line.variantId), { activeOnly: true });

    await this.transaction(({ inventory }) =>
      this.ledger(inventory, tenant).receive(locationId, lines, {
        reason: meta.note ?? null,
        referenceType: meta.reference ? "SUPPLIER_DOCUMENT" : null,
        referenceId: meta.reference ?? null,
      }),
    );
  }

  /** Stock count or write-off. Managers only (enforced by the route). */
  async adjust(
    tenant: MembershipContext,
    locationId: string,
    counts: { variantId: string; countedQuantity: number }[],
    reason: AdjustReason,
    note?: string,
  ): Promise<void> {
    await this.locations.assertAccess(tenant, locationId);
    await this.assertVariants(tenant.businessId, counts.map((count) => count.variantId), { activeOnly: false });

    await this.transaction(({ inventory }) =>
      this.ledger(inventory, tenant).adjustTo(locationId, counts, { reason: note ? `${reason}: ${note}` : reason }),
    );
  }

  // ─────────────── Internals ───────────────

  private ledger(inventory: InventoryRepository, tenant: MembershipContext): StockLedger {
    return new StockLedger(inventory, { businessId: tenant.businessId, actorUserId: tenant.userId });
  }

  /** Every variant must belong to the business; receipts also refuse archived variants. */
  private async assertVariants(businessId: string, variantIds: string[], { activeOnly }: { activeOnly: boolean }) {
    for (const variantId of variantIds) {
      const variant = await this.repos.variants.findById(businessId, variantId);
      if (!variant) throw new NotFoundError(`Variant ${variantId}`);
      if (activeOnly && variant.status !== "ACTIVE") {
        throw new BusinessRuleError(`Variant ${variant.sku} is archived`, "VARIANT_ARCHIVED");
      }
    }
  }

  private inactive(): ForbiddenError {
    return new ForbiddenError("This location is inactive", "LOCATION_INACTIVE");
  }
}
