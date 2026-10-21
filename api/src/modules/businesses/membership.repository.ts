import type { MemberRole, Membership, User } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export type MembershipWithUser = Membership & { user: Pick<User, "id" | "email" | "fullName"> };

export class MembershipRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Membership of an active user in an active business (with the business currency); null otherwise. */
  findActive(businessId: string, userId: string): Promise<(Membership & { business: { currency: string } }) | null> {
    return this.db.membership.findFirst({
      where: { businessId, userId, business: { status: "ACTIVE" }, user: { status: "ACTIVE" } },
      include: { business: { select: { currency: true } } },
    });
  }

  find(businessId: string, userId: string): Promise<Membership | null> {
    return this.db.membership.findUnique({ where: { businessId_userId: { businessId, userId } } });
  }

  list(businessId: string): Promise<MembershipWithUser[]> {
    return this.db.membership.findMany({
      where: { businessId },
      include: { user: { select: { id: true, email: true, fullName: true } } },
      orderBy: { createdAt: "asc" },
    });
  }

  create(businessId: string, userId: string, role: MemberRole): Promise<MembershipWithUser> {
    return this.db.membership.create({
      data: { businessId, userId, role },
      include: { user: { select: { id: true, email: true, fullName: true } } },
    });
  }

  updateRole(id: string, role: MemberRole): Promise<MembershipWithUser> {
    return this.db.membership.update({
      where: { id },
      data: { role },
      include: { user: { select: { id: true, email: true, fullName: true } } },
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.membership.delete({ where: { id } });
  }

  /**
   * Locks the business's owner rows until the transaction ends, so two concurrent
   * demotions/removals cannot leave a business with no owner. Call inside a transaction.
   */
  async lockOwners(businessId: string): Promise<number> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM memberships WHERE business_id = ${businessId}::uuid AND role = 'OWNER' FOR UPDATE`;
    return rows.length;
  }
}
