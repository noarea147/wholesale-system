import type { DocumentLocale } from "../../lib/locale.js";
import type { Business, MemberRole } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export interface CreateBusinessData {
  name: string;
  slug: string;
  currency: string;
  timezone?: string;
  locale: DocumentLocale;
}

export type BusinessWithRole = Business & { role: MemberRole };

export class BusinessRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Creates the business and its first owner in one statement (atomic). */
  createWithOwner(data: CreateBusinessData, ownerUserId: string): Promise<Business> {
    return this.db.business.create({
      data: { ...data, memberships: { create: { userId: ownerUserId, role: "OWNER" } } },
    });
  }

  findById(id: string): Promise<Business | null> {
    return this.db.business.findUnique({ where: { id } });
  }

  /** Who receives messages written to the shop: active owners and managers. */
  async contactRecipients(businessId: string): Promise<{ email: string; locale: string }[]> {
    const rows = await this.db.membership.findMany({
      where: { businessId, role: { in: ["OWNER", "MANAGER"] }, user: { status: "ACTIVE" } },
      select: { user: { select: { email: true, locale: true } } },
    });
    return rows.map((row) => row.user);
  }

  findBySlug(slug: string): Promise<Business | null> {
    return this.db.business.findUnique({ where: { slug } });
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await this.db.business.count({ where: { slug } })) > 0;
  }

  async listForUser(userId: string): Promise<BusinessWithRole[]> {
    const memberships = await this.db.membership.findMany({
      where: { userId },
      include: { business: true },
      orderBy: { createdAt: "asc" },
    });
    return memberships.map(({ business, role }) => ({ ...business, role }));
  }

  update(
    id: string,
    data: {
      name?: string;
      deliveryEnabled?: boolean;
      pickupEnabled?: boolean;
      deliveryFee?: number;
      freeDeliveryThreshold?: number | null;
      timezone?: string;
      orderConfirmationMinutes?: number;
      legalName?: string | null;
      taxId?: string | null;
      legalAddress?: string | null;
      vatRateBps?: number;
    },
  ): Promise<Business> {
    return this.db.business.update({ where: { id }, data });
  }
}
