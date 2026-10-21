import type { BusinessCustomer, CustomerStatus, PriceList, User } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export type CustomerWithRelations = BusinessCustomer & {
  user: Pick<User, "id" | "email" | "fullName" | "phone">;
  priceList: Pick<PriceList, "id" | "name" | "status"> | null;
};

const relations = {
  user: { select: { id: true, email: true, fullName: true, phone: true } },
  priceList: { select: { id: true, name: true, status: true } },
} as const;

export class CustomerRepository {
  constructor(private readonly db: Db | Tx) {}

  async list(businessId: string, filters: { priceListId?: string }, page: PageQuery): Promise<Page<CustomerWithRelations>> {
    const rows = await this.db.businessCustomer.findMany({
      where: { businessId, ...(filters.priceListId ? { priceListId: filters.priceListId } : {}) },
      include: relations,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  findById(businessId: string, id: string): Promise<CustomerWithRelations | null> {
    return this.db.businessCustomer.findFirst({ where: { businessId, id }, include: relations });
  }

  findByUser(businessId: string, userId: string): Promise<BusinessCustomer | null> {
    return this.db.businessCustomer.findUnique({ where: { businessId_userId: { businessId, userId } } });
  }

  create(businessId: string, userId: string, priceListId: string | null): Promise<CustomerWithRelations> {
    return this.db.businessCustomer.create({ data: { businessId, userId, priceListId }, include: relations });
  }

  update(
    businessId: string,
    id: string,
    data: { priceListId?: string | null; status?: CustomerStatus; companyName?: string | null; taxId?: string | null },
  ): Promise<CustomerWithRelations> {
    return this.db.businessCustomer.update({ where: { id, businessId }, data, include: relations });
  }

  /** Makes sure a signed-in buyer is on the business's customer list (as retail if new). */
  async ensure(businessId: string, userId: string): Promise<void> {
    await this.db.businessCustomer.upsert({
      where: { businessId_userId: { businessId, userId } },
      create: { businessId, userId },
      update: {},
    });
  }

  async delete(businessId: string, id: string): Promise<void> {
    await this.db.businessCustomer.delete({ where: { id, businessId } });
  }

  /**
   * The price list that applies to this user in this business, or null for retail.
   * Applies only when both the customer and the price list are ACTIVE.
   */
  async activePriceListId(businessId: string, userId: string): Promise<string | null> {
    const customer = await this.db.businessCustomer.findFirst({
      where: { businessId, userId, status: "ACTIVE", priceList: { status: "ACTIVE" } },
      select: { priceListId: true },
    });
    return customer?.priceListId ?? null;
  }
}
