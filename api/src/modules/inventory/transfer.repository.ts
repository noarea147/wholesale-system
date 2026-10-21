import type { Location, Prisma, StockTransfer, StockTransferLine, TransferStatus, Variant } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";
import type { StockLine } from "./stock-ledger.js";

type LocationRef = Pick<Location, "id" | "name" | "code" | "type">;

export type TransferWithDetails = StockTransfer & {
  fromLocation: LocationRef;
  toLocation: LocationRef;
  lines: (StockTransferLine & { variant: Pick<Variant, "id" | "sku" | "name"> })[];
};

const details = {
  fromLocation: { select: { id: true, name: true, code: true, type: true } },
  toLocation: { select: { id: true, name: true, code: true, type: true } },
  lines: { include: { variant: { select: { id: true, sku: true, name: true } } }, orderBy: { variantId: "asc" } },
} satisfies Prisma.StockTransferInclude;

export class TransferRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Creates the transfer and its lines. Call inside a transaction. */
  async create(data: {
    businessId: string;
    fromLocationId: string;
    toLocationId: string;
    note: string;
    createdById: string;
    lines: StockLine[];
  }): Promise<StockTransfer> {
    const { lines, businessId, ...rest } = data;
    const transfer = await this.db.stockTransfer.create({ data: { businessId, ...rest } });
    await this.db.stockTransferLine.createMany({
      data: lines.map((line) => ({ businessId, transferId: transfer.id, ...line })),
    });
    return transfer;
  }

  findById(businessId: string, id: string): Promise<TransferWithDetails | null> {
    return this.db.stockTransfer.findUnique({ where: { businessId_id: { businessId, id } }, include: details });
  }

  /**
   * Moves an IN_TRANSIT transfer to its final status. Returns false if it was not
   * in transit (already received/cancelled, possibly by a concurrent request).
   */
  async close(businessId: string, id: string, status: Exclude<TransferStatus, "IN_TRANSIT">, closedById: string): Promise<boolean> {
    const { count } = await this.db.stockTransfer.updateMany({
      where: { businessId, id, status: "IN_TRANSIT" },
      data: { status, closedById, closedAt: new Date() },
    });
    return count === 1;
  }

  async list(
    businessId: string,
    filters: { status?: TransferStatus; locationIds?: string[] },
    page: PageQuery,
  ): Promise<Page<TransferWithDetails>> {
    const rows = await this.db.stockTransfer.findMany({
      where: {
        businessId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.locationIds
          ? { OR: [{ fromLocationId: { in: filters.locationIds } }, { toLocationId: { in: filters.locationIds } }] }
          : {}),
      },
      include: details,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }
}
