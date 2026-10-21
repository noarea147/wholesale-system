import type { MemberRole } from "@prisma/client";
import { asDocumentLocale, type Locale } from "../../lib/locale.js";
import { BusinessRuleError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { slugify, uniqueSlug } from "../../lib/slug.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { UserRepository } from "../users/user.repository.js";
import type { BusinessRepository } from "./business.repository.js";
import type { MembershipRepository } from "./membership.repository.js";
import { toBusinessDto, toMemberDto, type BusinessDto, type MemberDto } from "./business.dto.js";
import type { CreateBusinessInput, UpdateBusinessInput } from "./business.schemas.js";
import { memberPolicy } from "./member-roles.js";
import type { MembershipContext } from "../../http/types.js";
import type { AuditRepository } from "../audit/audit.repository.js";

export interface BusinessRepos {
  businesses: BusinessRepository;
  memberships: MembershipRepository;
  users: UserRepository;
  audit: AuditRepository;
}

export class BusinessService {
  constructor(
    private readonly repos: BusinessRepos,
    private readonly transaction: TransactionRunner<BusinessRepos>,
  ) {}

  /** `locale`: the creator's language, used for the business's documents until changed in settings. */
  async create(ownerUserId: string, input: CreateBusinessInput, locale: Locale): Promise<BusinessDto> {
    const slug = await uniqueSlug(slugify(input.name, "business"), (candidate) =>
      this.repos.businesses.slugExists(candidate),
    );
    const business = await this.repos.businesses.createWithOwner({ ...input, slug, locale: asDocumentLocale(locale) }, ownerUserId);
    return toBusinessDto(business, "OWNER");
  }

  async listMine(userId: string): Promise<BusinessDto[]> {
    const businesses = await this.repos.businesses.listForUser(userId);
    return businesses.map((business) => toBusinessDto(business, business.role));
  }

  async get(membership: MembershipContext): Promise<BusinessDto> {
    const business = await this.repos.businesses.findById(membership.businessId);
    if (!business) throw new NotFoundError("Business");
    return toBusinessDto(business, membership.role, membership.support);
  }

  async update(membership: MembershipContext, input: UpdateBusinessInput): Promise<BusinessDto> {
    return this.transaction(async ({ businesses, audit }) => {
      const business = await businesses.update(membership.businessId, input);
      await audit.record({
        businessId: membership.businessId,
        actorUserId: membership.userId,
        action: "business.updated",
        targetType: "business",
        targetId: membership.businessId,
        data: { changes: input },
      });
      return toBusinessDto(business, membership.role, membership.support);
    });
  }

  // ─────────────── Members ───────────────

  async listMembers(businessId: string): Promise<MemberDto[]> {
    return (await this.repos.memberships.list(businessId)).map(toMemberDto);
  }

  async changeMemberRole(actor: MembershipContext, targetUserId: string, role: MemberRole): Promise<MemberDto> {
    return this.transaction(async ({ memberships, audit }) => {
      const ownerCount = await memberships.lockOwners(actor.businessId);
      if (!memberPolicy.canChangeRole(await this.currentRole(memberships, actor))) throw new ForbiddenError();

      const target = await memberships.find(actor.businessId, targetUserId);
      if (!target) throw new NotFoundError("Member");
      if (target.role === "OWNER" && role !== "OWNER" && ownerCount <= 1) throw this.lastOwner();

      const updated = await memberships.updateRole(target.id, role);
      await audit.record({
        businessId: actor.businessId,
        actorUserId: actor.userId,
        action: "member.role_changed",
        targetType: "membership",
        targetId: targetUserId,
        data: { from: target.role, to: role },
      });
      return toMemberDto(updated);
    });
  }

  async removeMember(actor: MembershipContext, targetUserId: string): Promise<void> {
    await this.transaction(async ({ memberships, audit }) => {
      const ownerCount = await memberships.lockOwners(actor.businessId);
      const actorRole = await this.currentRole(memberships, actor);
      const target = await memberships.find(actor.businessId, targetUserId);
      if (!target) throw new NotFoundError("Member");

      const isSelf = actor.userId === targetUserId;
      if (!memberPolicy.canRemove(actorRole, target.role, isSelf)) throw new ForbiddenError();
      if (target.role === "OWNER" && ownerCount <= 1) throw this.lastOwner();

      await memberships.delete(target.id);
      await audit.record({
        businessId: actor.businessId,
        actorUserId: actor.userId,
        action: isSelf ? "member.left" : "member.removed",
        targetType: "membership",
        targetId: targetUserId,
        data: { role: target.role },
      });
    });
  }

  // ─────────────── Internals ───────────────

  /**
   * The role checked by the route guard was read before this transaction started.
   * Re-read it under the lock so a member demoted a moment ago cannot act on a stale role.
   */
  private async currentRole(memberships: MembershipRepository, actor: MembershipContext): Promise<MemberRole> {
    if (actor.support) return "OWNER"; // a platform admin: re-checked by the guard on every request
    const current = await memberships.find(actor.businessId, actor.userId);
    if (!current) throw new NotFoundError("Business");
    return current.role;
  }

  private lastOwner(): BusinessRuleError {
    return new BusinessRuleError("A business must keep at least one owner", "LAST_OWNER");
  }
}
