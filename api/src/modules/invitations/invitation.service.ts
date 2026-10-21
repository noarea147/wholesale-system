import type { Invitation, MemberRole } from "@prisma/client";
import { asLocale } from "../../lib/locale.js";
import type { MembershipContext } from "../../http/types.js";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { generateToken, hashToken } from "../../lib/crypto.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { BusinessRepository } from "../businesses/business.repository.js";
import { toBusinessDto, type BusinessDto } from "../businesses/business.dto.js";
import { memberPolicy } from "../businesses/member-roles.js";
import type { MembershipRepository } from "../businesses/membership.repository.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { invitationMessage } from "../mail/templates.js";
import type { UserRepository } from "../users/user.repository.js";
import type { InvitationRepository } from "./invitation.repository.js";

const INVITATION_TTL_DAYS = 7;

export interface InvitationRepos {
  invitations: InvitationRepository;
  memberships: MembershipRepository;
  businesses: BusinessRepository;
  users: UserRepository;
  emails: EmailOutboxRepository;
  audit: AuditRepository;
}

export function toInvitationDto(invitation: Invitation) {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    expiresAt: invitation.expiresAt.toISOString(),
    createdAt: invitation.createdAt.toISOString(),
  };
}

/**
 * The only way into a business. The invitee accepts with an account using the invited
 * address, which both proves they own it and records their consent to join.
 */
export class InvitationService {
  constructor(
    private readonly repos: InvitationRepos,
    private readonly transaction: TransactionRunner<InvitationRepos>,
    private readonly emails: EmailDeliveryService,
    private readonly appUrl: string,
  ) {}

  async invite(actor: MembershipContext, email: string, role: MemberRole) {
    const token = generateToken();

    const { invitation, emailId } = await this.transaction(async (repos) => {
      // Re-read the inviter's role inside the transaction (it may have just changed).
      const inviterRole = actor.support ? "OWNER" : (await repos.memberships.find(actor.businessId, actor.userId))?.role;
      if (!inviterRole || !memberPolicy.canAssign(inviterRole, role)) throw new ForbiddenError();

      const existingUser = await repos.users.findByEmail(email);
      if (existingUser && (await repos.memberships.find(actor.businessId, existingUser.id))) {
        throw new ConflictError("This person is already a member", "ALREADY_MEMBER");
      }

      await repos.invitations.revokeOpen(actor.businessId, email);
      const created = await repos.invitations.create({
        businessId: actor.businessId,
        email,
        role,
        tokenHash: hashToken(token),
        invitedById: actor.userId,
        expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000),
      });

      const business = (await repos.businesses.findById(actor.businessId))!;
      const inviterUser = (await repos.users.findById(actor.userId))!;
      const queued = await repos.emails.enqueue(
        invitationMessage(
          // The invitee's language if they already have an account, else the inviter's.
          asLocale(existingUser?.locale ?? inviterUser.locale),
          email,
          { businessName: business.name, inviterName: inviterUser.fullName, role },
          `${this.appUrl}/invitations/accept?token=${token}`,
          INVITATION_TTL_DAYS,
        ),
      );
      await repos.audit.record({
        businessId: actor.businessId,
        actorUserId: actor.userId,
        action: "invitation.created",
        targetType: "invitation",
        targetId: created.id,
        data: { email, role },
      });
      return { invitation: created, emailId: queued };
    });

    await this.emails.deliverNow([emailId]);
    return toInvitationDto(invitation);
  }

  async listOpen(businessId: string) {
    return (await this.repos.invitations.listOpen(businessId)).map(toInvitationDto);
  }

  async revoke(actor: MembershipContext, invitationId: string): Promise<void> {
    await this.transaction(async ({ invitations, audit }) => {
      if (!(await invitations.revoke(actor.businessId, invitationId))) throw new NotFoundError("Invitation");
      await audit.record({
        businessId: actor.businessId,
        actorUserId: actor.userId,
        action: "invitation.revoked",
        targetType: "invitation",
        targetId: invitationId,
      });
    });
  }

  /** What the accept page shows before the person signs in. */
  async preview(token: string) {
    const invitation = await this.repos.invitations.findUsable(hashToken(token));
    if (!invitation || invitation.business.status !== "ACTIVE") throw this.invalid();
    return { businessName: invitation.business.name, role: invitation.role, email: invitation.email };
  }

  async accept(userId: string, token: string): Promise<BusinessDto> {
    return this.transaction(async ({ invitations, memberships, businesses, users, audit }) => {
      const invitation = await invitations.findUsable(hashToken(token));
      if (!invitation || invitation.business.status !== "ACTIVE") throw this.invalid();

      const user = await users.findById(userId);
      if (!user || user.email !== invitation.email) {
        throw new ForbiddenError(
          "This invitation was sent to a different email address; sign in with that address",
          "INVITATION_EMAIL_MISMATCH",
        );
      }
      if (!(await invitations.markAccepted(invitation.id))) throw this.invalid();

      if (!(await memberships.find(invitation.businessId, userId))) {
        await memberships.create(invitation.businessId, userId, invitation.role);
      }
      // The link reached this mailbox, which proves the address belongs to the user.
      if (!user.emailVerifiedAt) await users.markEmailVerified(userId, new Date());

      await audit.record({
        businessId: invitation.businessId,
        actorUserId: userId,
        action: "member.joined",
        targetType: "membership",
        targetId: userId,
        data: { role: invitation.role, invitationId: invitation.id },
      });

      const membership = (await memberships.find(invitation.businessId, userId))!;
      return toBusinessDto((await businesses.findById(invitation.businessId))!, membership.role);
    });
  }

  private invalid(): AppError {
    return new AppError(400, "LINK_INVALID", "This invitation is invalid, expired or already used");
  }
}
