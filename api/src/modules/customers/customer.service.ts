import type { CustomerStatus } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { PriceListRepository } from "../pricing/price-list.repository.js";
import type { UserRepository } from "../users/user.repository.js";
import type { CustomerRepository } from "./customer.repository.js";
import { toCustomerDto, type CustomerDto } from "./customer.dto.js";

export interface CustomerRepos {
  customers: CustomerRepository;
  priceLists: PriceListRepository;
  users: UserRepository;
  audit: AuditRepository;
}

export class CustomerService {
  constructor(
    private readonly repos: CustomerRepos,
    private readonly transaction: TransactionRunner<CustomerRepos>,
  ) {}

  async list(businessId: string, query: PageQuery & { priceListId?: string }): Promise<Page<CustomerDto>> {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.customers.list(businessId, filters, { cursor, limit }), toCustomerDto);
  }

  /** Registers an existing user as a customer of this business, optionally on a wholesale price list. */
  async add(tenant: MembershipContext, email: string, priceListId: string | null): Promise<CustomerDto> {
    const { businessId } = tenant;
    const user = await this.repos.users.findByEmail(email);
    if (!user || user.status !== "ACTIVE") throw new NotFoundError("User");
    if (priceListId) await this.assertAssignable(businessId, priceListId);

    if (await this.repos.customers.findByUser(businessId, user.id)) {
      throw new ConflictError("This user is already a customer", "ALREADY_CUSTOMER");
    }
    return this.transaction(async ({ customers, audit }) => {
      const customer = await customers.create(businessId, user.id, priceListId);
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "customer.added",
        targetType: "customer",
        targetId: customer.id,
        data: { userId: user.id, priceListId },
      });
      return toCustomerDto(customer);
    });
  }

  /** Changing someone's price list or blocking them changes what they pay: always audited. */
  async update(
    tenant: MembershipContext,
    customerId: string,
    input: { priceListId?: string | null; status?: CustomerStatus },
  ): Promise<CustomerDto> {
    const { businessId } = tenant;
    const before = await this.repos.customers.findById(businessId, customerId);
    if (!before) throw new NotFoundError("Customer");
    if (input.priceListId) await this.assertAssignable(businessId, input.priceListId);

    return this.transaction(async ({ customers, audit }) => {
      const customer = await customers.update(businessId, customerId, input);
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "customer.updated",
        targetType: "customer",
        targetId: customerId,
        data: { before: { priceListId: before.priceListId, status: before.status }, changes: input },
      });
      return toCustomerDto(customer);
    });
  }

  async remove(tenant: MembershipContext, customerId: string): Promise<void> {
    const { businessId } = tenant;
    if (!(await this.repos.customers.findById(businessId, customerId))) throw new NotFoundError("Customer");
    await this.transaction(async ({ customers, audit }) => {
      await customers.delete(businessId, customerId);
      await audit.record({ businessId, actorUserId: tenant.userId, action: "customer.removed", targetType: "customer", targetId: customerId });
    });
  }

  private async assertAssignable(businessId: string, priceListId: string): Promise<void> {
    const priceList = await this.repos.priceLists.findById(businessId, priceListId);
    if (!priceList) throw new NotFoundError("Price list");
    if (priceList.status !== "ACTIVE") {
      throw new BusinessRuleError("Archived price lists cannot be assigned", "PRICE_LIST_ARCHIVED");
    }
  }
}
