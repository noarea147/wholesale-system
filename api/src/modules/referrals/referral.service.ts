import { randomInt } from "node:crypto";
import type { CommissionEntry } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import { money } from "../../lib/money.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { LocationRepository } from "../locations/location.repository.js";
import type { UserRepository } from "../users/user.repository.js";
import type { ReferralCodeWithParties, ReferralRepository } from "./referral.repository.js";
import type { CreateReferralInput, UpdateReferralInput } from "./referral.schemas.js";

// No 0/O/1/I: codes are read aloud and typed from posters.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface ReferralRepos {
  referrals: ReferralRepository;
  users: UserRepository;
  locations: LocationRepository;
  audit: AuditRepository;
}

/**
 * Referral codes (the old "checkout points"), now paying partners a percentage of what
 * their customers buy. Commissions are written by order completion (see OrderSettlement);
 * this service manages codes, payouts and the partner's view.
 */
export class ReferralService {
  constructor(
    private readonly repos: ReferralRepos,
    private readonly transaction: TransactionRunner<ReferralRepos>,
    private readonly appUrl: string,
  ) {}

  // ─────────────── Business side ───────────────

  async list(tenant: MembershipContext) {
    const codes = await this.repos.referrals.listForBusiness(tenant.businessId);
    return this.withTotals(codes);
  }

  async create(tenant: MembershipContext, input: CreateReferralInput) {
    const partner = await this.repos.users.findByEmail(input.partnerEmail);
    if (!partner || partner.status !== "ACTIVE") throw new NotFoundError("User");
    if (input.locationId) await this.assertPointOfSale(tenant.businessId, input.locationId);

    const code = input.code ?? (await this.generateCode(tenant.businessId));
    if (input.code && (await this.repos.referrals.codeExists(tenant.businessId, code))) {
      throw new ConflictError("This code is already used", "CODE_TAKEN");
    }

    const created = await this.transaction(async ({ referrals, audit }) => {
      const referral = await referrals.create({
        businessId: tenant.businessId,
        code,
        partnerUserId: partner.id,
        commissionBps: input.commissionBps,
        locationId: input.locationId ?? null,
      });
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "referral.created",
        targetType: "referral_code",
        targetId: referral.id,
        data: { code, partnerUserId: partner.id, commissionBps: input.commissionBps },
      });
      return referral;
    });
    return (await this.withTotals([created]))[0]!;
  }

  /** Rate changes apply to future orders only: each order froze its rate at checkout. */
  async update(tenant: MembershipContext, referralId: string, input: UpdateReferralInput) {
    if (!(await this.repos.referrals.findById(tenant.businessId, referralId))) throw new NotFoundError("Referral code");
    if (input.locationId) await this.assertPointOfSale(tenant.businessId, input.locationId);

    const updated = await this.transaction(async ({ referrals, audit }) => {
      const referral = await referrals.update(tenant.businessId, referralId, input);
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "referral.updated",
        targetType: "referral_code",
        targetId: referralId,
        data: { changes: input },
      });
      return referral;
    });
    return (await this.withTotals([updated]))[0]!;
  }

  /** Records money paid to the partner. Never more than they have earned and not yet been paid. */
  async recordPayout(tenant: MembershipContext, referralId: string, amount: number, note: string) {
    await this.transaction(async ({ referrals, audit }) => {
      if (!(await referrals.lock(tenant.businessId, referralId))) throw new NotFoundError("Referral code");
      const referral = (await referrals.findById(tenant.businessId, referralId))!;
      const totals = (await referrals.totals([referralId])).get(referralId) ?? { earned: 0, paid: 0 };
      const balance = totals.earned - totals.paid;
      if (amount > balance) {
        throw new BusinessRuleError("The payout is larger than the unpaid balance", "PAYOUT_EXCEEDS_BALANCE", {
          balance: money(balance, referral.business.currency),
        });
      }
      await referrals.addEntry({
        businessId: tenant.businessId,
        referralCodeId: referralId,
        partnerUserId: referral.partnerUserId,
        type: "PAYOUT",
        amount: -amount,
        note,
        createdById: tenant.userId,
      });
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "referral.payout_recorded",
        targetType: "referral_code",
        targetId: referralId,
        data: { amount, note },
      });
    });
    return this.get(tenant, referralId);
  }

  async get(tenant: MembershipContext, referralId: string) {
    const referral = await this.repos.referrals.findById(tenant.businessId, referralId);
    if (!referral) throw new NotFoundError("Referral code");
    return (await this.withTotals([referral]))[0]!;
  }

  async entries(tenant: MembershipContext, referralId: string, page: PageQuery) {
    const referral = await this.repos.referrals.findById(tenant.businessId, referralId);
    if (!referral) throw new NotFoundError("Referral code");
    return mapPage(await this.repos.referrals.entries(referralId, page), (entry) => toEntryDto(entry, referral.business.currency));
  }

  // ─────────────── Partner side ───────────────

  async listMine(partnerUserId: string) {
    return this.withTotals(await this.repos.referrals.listForPartner(partnerUserId));
  }

  async myEntries(partnerUserId: string, referralId: string, page: PageQuery) {
    const mine = (await this.repos.referrals.listForPartner(partnerUserId)).find((code) => code.id === referralId);
    if (!mine) throw new NotFoundError("Referral code");
    return mapPage(await this.repos.referrals.entries(referralId, page), (entry) => toEntryDto(entry, mine.business.currency));
  }

  // ─────────────── Internals ───────────────

  private async withTotals(codes: ReferralCodeWithParties[]) {
    const totals = await this.repos.referrals.totals(codes.map((code) => code.id));
    return codes.map((code) => {
      const { earned, paid } = totals.get(code.id) ?? { earned: 0, paid: 0 };
      const currency = code.business.currency;
      return {
        id: code.id,
        code: code.code,
        status: code.status,
        commissionBps: code.commissionBps,
        locationId: code.locationId,
        partner: code.partner,
        shop: { name: code.business.name, slug: code.business.slug },
        shareUrl: `${this.appUrl}/shops/${code.business.slug}?ref=${code.code}`,
        earned: money(earned, currency),
        paid: money(paid, currency),
        balance: money(earned - paid, currency),
        createdAt: code.createdAt.toISOString(),
      };
    });
  }

  private async assertPointOfSale(businessId: string, locationId: string): Promise<void> {
    const location = await this.repos.locations.findById(businessId, locationId);
    if (!location || location.type !== "POINT_OF_SALE") throw new NotFoundError("Point of sale");
  }

  private async generateCode(businessId: string): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
      if (!(await this.repos.referrals.codeExists(businessId, code))) return code;
    }
    throw new ConflictError("Could not generate a unique code; provide one", "CODE_UNAVAILABLE");
  }
}

function toEntryDto(entry: CommissionEntry, currency: string) {
  return {
    id: entry.id,
    type: entry.type,
    amount: money(entry.amount, currency),
    orderId: entry.orderId,
    note: entry.note,
    at: entry.createdAt.toISOString(),
  };
}
