import type { TradeApplication, TradeApplicationStatus } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export type ApplicationWithParties = TradeApplication & {
  user: { id: string; email: string; fullName: string; locale: string };
  business: { id: string; name: string; slug: string };
};

const parties = {
  user: { select: { id: true, email: true, fullName: true, locale: true } },
  business: { select: { id: true, name: true, slug: true } },
} as const;

export class TradeApplicationRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: {
    businessId: string;
    userId: string;
    companyName: string;
    taxId: string | null;
    phone: string;
    message: string;
  }): Promise<ApplicationWithParties> {
    return this.db.tradeApplication.create({ data, include: parties });
  }

  findPending(businessId: string, userId: string): Promise<TradeApplication | null> {
    return this.db.tradeApplication.findFirst({ where: { businessId, userId, status: "PENDING" } });
  }

  findById(businessId: string, id: string): Promise<ApplicationWithParties | null> {
    return this.db.tradeApplication.findFirst({ where: { businessId, id }, include: parties });
  }

  async listForBusiness(
    businessId: string,
    filters: { status?: TradeApplicationStatus },
    page: PageQuery,
  ): Promise<Page<ApplicationWithParties>> {
    const rows = await this.db.tradeApplication.findMany({
      where: { businessId, ...(filters.status ? { status: filters.status } : {}) },
      include: parties,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  listForUser(userId: string): Promise<ApplicationWithParties[]> {
    return this.db.tradeApplication.findMany({ where: { userId }, include: parties, orderBy: { createdAt: "desc" } });
  }

  /** Moves a PENDING application to a final state; false if someone decided first. */
  async decide(
    id: string,
    data: { status: Exclude<TradeApplicationStatus, "PENDING">; decidedById: string; decisionNote: string | null; priceListId?: string },
  ): Promise<boolean> {
    const { count } = await this.db.tradeApplication.updateMany({
      where: { id, status: "PENDING" },
      data: { ...data, decidedAt: new Date() },
    });
    return count === 1;
  }
}
