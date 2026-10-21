import type { CommissionEntry, CommissionEntryType, ReferralCode, ReferralCodeStatus } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export type ReferralCodeWithParties = ReferralCode & {
  partner: { id: string; email: string; fullName: string };
  business: { name: string; slug: string; currency: string };
};

const parties = {
  partner: { select: { id: true, email: true, fullName: true } },
  business: { select: { name: true, slug: true, currency: true } },
} as const;

export class ReferralRepository {
  constructor(private readonly db: Db | Tx) {}

  listForBusiness(businessId: string): Promise<ReferralCodeWithParties[]> {
    return this.db.referralCode.findMany({ where: { businessId }, include: parties, orderBy: { createdAt: "desc" } });
  }

  listForPartner(partnerUserId: string): Promise<ReferralCodeWithParties[]> {
    return this.db.referralCode.findMany({ where: { partnerUserId }, include: parties, orderBy: { createdAt: "desc" } });
  }

  findById(businessId: string, id: string): Promise<ReferralCodeWithParties | null> {
    return this.db.referralCode.findFirst({ where: { businessId, id }, include: parties });
  }

  findActiveByCode(businessId: string, code: string): Promise<ReferralCode | null> {
    return this.db.referralCode.findFirst({ where: { businessId, code, status: "ACTIVE" } });
  }

  async codeExists(businessId: string, code: string): Promise<boolean> {
    return (await this.db.referralCode.count({ where: { businessId, code } })) > 0;
  }

  create(data: {
    businessId: string;
    code: string;
    partnerUserId: string;
    commissionBps: number;
    locationId: string | null;
  }): Promise<ReferralCodeWithParties> {
    return this.db.referralCode.create({ data, include: parties });
  }

  update(
    businessId: string,
    id: string,
    data: { status?: ReferralCodeStatus; commissionBps?: number; locationId?: string | null },
  ): Promise<ReferralCodeWithParties> {
    return this.db.referralCode.update({ where: { businessId_id: { businessId, id } }, data, include: parties });
  }

  /** Locks the code row so payouts for one partner/code are serialised (no double payout). */
  async lock(businessId: string, id: string): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM referral_codes WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return rows.length === 1;
  }

  // ─────────────── Ledger ───────────────

  async addEntry(data: {
    businessId: string;
    referralCodeId: string;
    partnerUserId: string;
    type: CommissionEntryType;
    amount: number;
    orderId?: string | null;
    note?: string | null;
    createdById?: string | null;
  }): Promise<void> {
    await this.db.commissionEntry.create({ data });
  }

  /** What an order's commission came to so far: earned at completion, minus reversals for returns. */
  async orderCommission(orderId: string): Promise<number> {
    const result = await this.db.commissionEntry.aggregate({ where: { orderId, type: { in: ["EARNED", "REVERSAL"] } }, _sum: { amount: true } });
    return result._sum.amount ?? 0;
  }

  /** Earned (minus returns) and paid per code. */
  async totals(referralCodeIds: string[]): Promise<Map<string, { earned: number; paid: number }>> {
    if (referralCodeIds.length === 0) return new Map();
    const rows = await this.db.commissionEntry.groupBy({
      by: ["referralCodeId", "type"],
      where: { referralCodeId: { in: referralCodeIds } },
      _sum: { amount: true },
    });
    const totals = new Map<string, { earned: number; paid: number }>();
    for (const row of rows) {
      const current = totals.get(row.referralCodeId) ?? { earned: 0, paid: 0 };
      if (row.type === "PAYOUT") current.paid += -(row._sum.amount ?? 0);
      else current.earned += row._sum.amount ?? 0; // EARNED, and REVERSAL (negative) when goods came back
      totals.set(row.referralCodeId, current);
    }
    return totals;
  }

  async entries(referralCodeId: string, page: PageQuery): Promise<Page<CommissionEntry>> {
    const rows = await this.db.commissionEntry.findMany({ where: { referralCodeId }, ...pageArgs(page) });
    return toPage(rows, page.limit);
  }
}
