import type { TradeApplicationStatus } from "@prisma/client";
import { asLocale } from "../../lib/locale.js";
import { NOTIFICATION_TEXTS } from "../notifications/notification-texts.js";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { CustomerRepository } from "../customers/customer.repository.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { tradeDecisionMessage } from "../mail/templates.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import type { PriceListRepository } from "../pricing/price-list.repository.js";
import type { CheckoutRepository } from "../orders/checkout.repository.js";
import type { ApplicationWithParties, TradeApplicationRepository } from "./trade-application.repository.js";

export interface TradeRepos {
  applications: TradeApplicationRepository;
  customers: CustomerRepository;
  priceLists: PriceListRepository;
  notifications: NotificationRepository;
  emails: EmailOutboxRepository;
  audit: AuditRepository;
  checkout: CheckoutRepository;
}

function toApplicationDto(application: ApplicationWithParties) {
  return {
    id: application.id,
    shop: { name: application.business.name, slug: application.business.slug },
    applicant: { id: application.user.id, email: application.user.email, fullName: application.user.fullName },
    companyName: application.companyName,
    taxId: application.taxId,
    phone: application.phone,
    message: application.message,
    status: application.status,
    decisionNote: application.decisionNote,
    decidedAt: application.decidedAt?.toISOString() ?? null,
    createdAt: application.createdAt.toISOString(),
  };
}

/**
 * How a retail customer becomes a wholesale customer, with the business's explicit approval.
 * Approval assigns a price list and records the company details printed on invoices.
 */
export class TradeApplicationService {
  constructor(
    private readonly repos: TradeRepos,
    private readonly transaction: TransactionRunner<TradeRepos>,
    private readonly emails: EmailDeliveryService,
    private readonly appUrl: string,
  ) {}

  // ─────────────── Applicant ───────────────

  async apply(
    userId: string,
    shopSlug: string,
    input: { companyName: string; taxId?: string; phone: string; message?: string },
  ) {
    const shop = await this.repos.checkout.shop(shopSlug);
    if (!shop) throw new NotFoundError("Shop");
    if (await this.repos.customers.activePriceListId(shop.id, userId)) {
      throw new ConflictError("You already have a trade account with this shop", "ALREADY_WHOLESALE");
    }
    const customer = await this.repos.customers.findByUser(shop.id, userId);
    if (customer?.status === "BLOCKED") {
      throw new BusinessRuleError("This shop does not accept applications from this account", "CUSTOMER_BLOCKED");
    }

    return this.transaction(async ({ applications, notifications }) => {
      if (await applications.findPending(shop.id, userId)) {
        throw new ConflictError("You already have an application under review", "APPLICATION_PENDING");
      }
      const application = await applications.create({
        businessId: shop.id,
        userId,
        companyName: input.companyName,
        taxId: input.taxId ?? null,
        phone: input.phone,
        message: input.message ?? "",
      });
      const managers = await notifications.managers(shop.id);
      await notifications.createMany(
        managers.map(({ userId, locale }) => ({
          userId,
          businessId: shop.id,
          type: "TRADE_APPLICATION_RECEIVED" as const,
          ...NOTIFICATION_TEXTS[asLocale(locale)].tradeReceived(input.companyName),
          data: { applicationId: application.id, businessId: shop.id },
        })),
      );
      return toApplicationDto(application);
    });
  }

  async listMine(userId: string) {
    return (await this.repos.applications.listForUser(userId)).map(toApplicationDto);
  }

  async withdraw(userId: string, applicationId: string) {
    const mine = (await this.repos.applications.listForUser(userId)).find((application) => application.id === applicationId);
    if (!mine) throw new NotFoundError("Application");
    if (!(await this.repos.applications.decide(applicationId, { status: "WITHDRAWN", decidedById: userId, decisionNote: null }))) {
      throw new BusinessRuleError("This application was already decided", "APPLICATION_CLOSED");
    }
  }

  // ─────────────── Business ───────────────

  async list(tenant: MembershipContext, query: PageQuery & { status?: TradeApplicationStatus }) {
    const { cursor, limit, status } = query;
    return mapPage(await this.repos.applications.listForBusiness(tenant.businessId, { status }, { cursor, limit }), toApplicationDto);
  }

  async approve(tenant: MembershipContext, applicationId: string, priceListId: string, note: string | null) {
    const priceList = await this.repos.priceLists.findById(tenant.businessId, priceListId);
    if (!priceList) throw new NotFoundError("Price list");
    if (priceList.status !== "ACTIVE") {
      throw new BusinessRuleError("Archived price lists cannot be assigned", "PRICE_LIST_ARCHIVED");
    }
    return this.decide(tenant, applicationId, "APPROVED", note, priceListId);
  }

  reject(tenant: MembershipContext, applicationId: string, reason: string) {
    return this.decide(tenant, applicationId, "REJECTED", reason);
  }

  private async decide(
    tenant: MembershipContext,
    applicationId: string,
    status: "APPROVED" | "REJECTED",
    note: string | null,
    priceListId?: string,
  ) {
    const application = await this.repos.applications.findById(tenant.businessId, applicationId);
    if (!application) throw new NotFoundError("Application");

    const emailId = await this.transaction(async ({ applications, customers, notifications, emails, audit }) => {
      const decided = await applications.decide(applicationId, {
        status,
        decidedById: tenant.userId,
        decisionNote: note,
        ...(priceListId ? { priceListId } : {}),
      });
      if (!decided) throw new BusinessRuleError("This application was already decided", "APPLICATION_CLOSED");

      if (status === "APPROVED") {
        await customers.ensure(tenant.businessId, application.userId);
        const customer = (await customers.findByUser(tenant.businessId, application.userId))!;
        await customers.update(tenant.businessId, customer.id, {
          priceListId: priceListId!,
          companyName: application.companyName,
          taxId: application.taxId,
        });
      }

      await notifications.createMany([
        {
          userId: application.userId,
          businessId: tenant.businessId,
          type: "TRADE_APPLICATION_DECIDED",
          ...NOTIFICATION_TEXTS[asLocale(application.user.locale)].tradeDecided(application.business.name, status === "APPROVED", note),
          data: { applicationId, status },
        },
      ]);
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: status === "APPROVED" ? "trade_application.approved" : "trade_application.rejected",
        targetType: "trade_application",
        targetId: applicationId,
        data: { userId: application.userId, priceListId: priceListId ?? null, note },
      });
      return emails.enqueue(
        tradeDecisionMessage(
          asLocale(application.user.locale),
          application.user.email,
          { shopName: application.business.name, contactName: application.user.fullName, approved: status === "APPROVED", note },
          `${this.appUrl}/shops/${application.business.slug}`,
        ),
      );
    });

    await this.emails.deliverNow([emailId]);
    return toApplicationDto((await this.repos.applications.findById(tenant.businessId, applicationId))!);
  }
}
