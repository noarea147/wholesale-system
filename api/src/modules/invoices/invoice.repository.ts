import type { Invoice, Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export class InvoiceRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Everything an invoice needs about its order, seller and buyer, in one read. */
  orderForInvoice(businessId: string, orderId: string) {
    return this.db.order.findUniqueOrThrow({
      where: { businessId_id: { businessId, id: orderId } },
      include: {
        lines: { orderBy: { sku: "asc" } },
        business: { select: { name: true, legalName: true, taxId: true, legalAddress: true, timezone: true } },
        customer: {
          select: { customerAccounts: { where: { businessId }, select: { companyName: true, taxId: true } } },
        },
      },
    });
  }

  /** How the business prints its documents: language and time zone. */
  documentSettings(businessId: string) {
    return this.db.business.findUniqueOrThrow({ where: { id: businessId }, select: { locale: true, timezone: true } });
  }

  create(data: Prisma.InvoiceUncheckedCreateInput): Promise<Invoice> {
    return this.db.invoice.create({ data });
  }

  findById(businessId: string, id: string): Promise<Invoice | null> {
    return this.db.invoice.findFirst({ where: { businessId, id } });
  }

  findByOrder(businessId: string, orderId: string): Promise<Invoice | null> {
    return this.db.invoice.findFirst({ where: { businessId, orderId } });
  }

  async list(businessId: string, page: PageQuery): Promise<Page<Invoice>> {
    const rows = await this.db.invoice.findMany({ where: { businessId }, ...pageArgs(page) });
    return toPage(rows, page.limit);
  }
}
