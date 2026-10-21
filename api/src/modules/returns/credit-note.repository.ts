import type { CreditNote, Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export class CreditNoteRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: Prisma.CreditNoteUncheckedCreateInput): Promise<CreditNote> {
    return this.db.creditNote.create({ data });
  }

  listForOrder(businessId: string, orderId: string): Promise<CreditNote[]> {
    return this.db.creditNote.findMany({ where: { businessId, orderId }, orderBy: { issuedAt: "asc" } });
  }

  findById(businessId: string, id: string): Promise<CreditNote | null> {
    return this.db.creditNote.findFirst({ where: { businessId, id } });
  }

  async list(businessId: string, page: PageQuery): Promise<Page<CreditNote>> {
    const rows = await this.db.creditNote.findMany({ where: { businessId }, ...pageArgs(page) });
    return toPage(rows, page.limit);
  }
}
