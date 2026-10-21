import type { Invitation, MemberRole } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export type InvitationWithBusiness = Invitation & { business: { id: string; name: string; status: string } };

export class InvitationRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: {
    businessId: string;
    email: string;
    role: MemberRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }): Promise<Invitation> {
    return this.db.invitation.create({ data });
  }

  /** Closes any open invitation for this email, so a resend replaces it. */
  async revokeOpen(businessId: string, email: string, at = new Date()): Promise<void> {
    await this.db.invitation.updateMany({
      where: { businessId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  async revoke(businessId: string, id: string, at = new Date()): Promise<boolean> {
    const { count } = await this.db.invitation.updateMany({
      where: { businessId, id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: at },
    });
    return count === 1;
  }

  listOpen(businessId: string, now = new Date()): Promise<Invitation[]> {
    return this.db.invitation.findMany({
      where: { businessId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
  }

  /** An open, unexpired invitation by its token hash, with its business. */
  findUsable(tokenHash: string, now = new Date()): Promise<InvitationWithBusiness | null> {
    return this.db.invitation.findFirst({
      where: { tokenHash, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      include: { business: { select: { id: true, name: true, status: true } } },
    });
  }

  /** Conditional, so one invitation can only ever be accepted once. */
  async markAccepted(id: string, at = new Date()): Promise<boolean> {
    const { count } = await this.db.invitation.updateMany({
      where: { id, acceptedAt: null, revokedAt: null },
      data: { acceptedAt: at },
    });
    return count === 1;
  }
}
