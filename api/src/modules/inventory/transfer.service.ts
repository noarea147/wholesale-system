import type { TransferStatus } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { VariantRepository } from "../catalog/products/variant.repository.js";
import type { LocationService } from "../locations/location.service.js";
import type { InventoryRepository } from "./inventory.repository.js";
import { toTransferDto } from "./inventory.dto.js";
import type { CreateTransferInput } from "./inventory.schemas.js";
import { StockLedger } from "./stock-ledger.js";
import type { TransferRepository } from "./transfer.repository.js";

export interface TransferRepos {
  transfers: TransferRepository;
  inventory: InventoryRepository;
  variants: VariantRepository;
}

/**
 * Transfer lifecycle: IN_TRANSIT → RECEIVED | CANCELLED (final).
 * - create:  stock leaves the source immediately (TRANSFER_OUT).
 * - receive: stock lands at the destination (TRANSFER_IN). Staff of the destination may receive.
 * - cancel:  stock returns to the source (TRANSFER_RETURN).
 * The status change and the stock movements commit together; closing is a conditional
 * update, so a transfer can never be received twice or both received and cancelled.
 */
export class TransferService {
  constructor(
    private readonly repos: TransferRepos,
    private readonly transaction: TransactionRunner<TransferRepos>,
    private readonly locations: LocationService,
  ) {}

  async list(tenant: MembershipContext, query: PageQuery & { status?: TransferStatus }) {
    const { cursor, limit, status } = query;
    const locationIds = (await this.locations.accessibleIds(tenant)) ?? undefined;
    const page = await this.repos.transfers.list(tenant.businessId, { status, locationIds }, { cursor, limit });
    return mapPage(page, toTransferDto);
  }

  async get(tenant: MembershipContext, transferId: string) {
    return toTransferDto(await this.findVisible(tenant, transferId));
  }

  async create(tenant: MembershipContext, input: CreateTransferInput) {
    const { businessId } = tenant;
    const [from, to] = await Promise.all([
      this.locations.assertAccess(tenant, input.fromLocationId),
      this.locations.assertAccess(tenant, input.toLocationId),
    ]);
    if (to.status !== "ACTIVE") throw new ForbiddenError("The destination location is inactive", "LOCATION_INACTIVE");
    for (const line of input.lines) {
      if (!(await this.repos.variants.findById(businessId, line.variantId))) throw new NotFoundError(`Variant ${line.variantId}`);
    }

    const transferId = await this.transaction(async ({ transfers, inventory }) => {
      const transfer = await transfers.create({
        businessId,
        fromLocationId: from.id,
        toLocationId: to.id,
        note: input.note ?? "",
        createdById: tenant.userId,
        lines: input.lines,
      });
      await this.ledger(inventory, tenant).takeOut(from.id, input.lines, "TRANSFER_OUT", this.reference(transfer.id));
      return transfer.id;
    });
    return this.get(tenant, transferId);
  }

  async receive(tenant: MembershipContext, transferId: string) {
    const transfer = await this.findVisible(tenant, transferId);
    await this.locations.assertAccess(tenant, transfer.toLocationId); // only the receiving side confirms

    await this.transaction(async ({ transfers, inventory }) => {
      if (!(await transfers.close(tenant.businessId, transferId, "RECEIVED", tenant.userId))) throw this.notInTransit();
      await this.ledger(inventory, tenant).putIn(transfer.toLocationId, this.lines(transfer), "TRANSFER_IN", this.reference(transferId));
    });
    return this.get(tenant, transferId);
  }

  async cancel(tenant: MembershipContext, transferId: string) {
    const transfer = await this.findVisible(tenant, transferId);

    await this.transaction(async ({ transfers, inventory }) => {
      if (!(await transfers.close(tenant.businessId, transferId, "CANCELLED", tenant.userId))) throw this.notInTransit();
      await this.ledger(inventory, tenant).putIn(
        transfer.fromLocationId,
        this.lines(transfer),
        "TRANSFER_RETURN",
        this.reference(transferId),
      );
    });
    return this.get(tenant, transferId);
  }

  // ─────────────── Internals ───────────────

  /** Staff only see transfers that start or end at one of their locations. */
  private async findVisible(tenant: MembershipContext, transferId: string) {
    const transfer = await this.repos.transfers.findById(tenant.businessId, transferId);
    if (!transfer) throw new NotFoundError("Transfer");
    const allowed = await this.locations.accessibleIds(tenant);
    if (allowed && !allowed.includes(transfer.fromLocationId) && !allowed.includes(transfer.toLocationId)) {
      throw new NotFoundError("Transfer");
    }
    return transfer;
  }

  private lines(transfer: { lines: { variantId: string; quantity: number }[] }) {
    return transfer.lines.map(({ variantId, quantity }) => ({ variantId, quantity }));
  }

  private ledger(inventory: InventoryRepository, tenant: MembershipContext): StockLedger {
    return new StockLedger(inventory, { businessId: tenant.businessId, actorUserId: tenant.userId });
  }

  private reference(transferId: string) {
    return { referenceType: "TRANSFER", referenceId: transferId };
  }

  private notInTransit(): ConflictError {
    return new ConflictError("This transfer is no longer in transit", "TRANSFER_CLOSED");
  }
}
