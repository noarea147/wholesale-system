import type { BusinessStatus, EmailStatus, OrderStatus, UserStatus } from "@prisma/client";
import { BusinessRuleError, NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import { money } from "../../lib/money.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import { toAuditDto, type AuditRepository } from "../audit/audit.repository.js";
import { toStaffOrderDto } from "../orders/order.dto.js";
import type { OrderRepository } from "../orders/order.repository.js";
import type { UserRepository } from "../users/user.repository.js";
import type { AdminBusinessRow, AdminRepository, AdminUserRow } from "./admin.repository.js";

export interface AdminRepos {
  admin: AdminRepository;
  audit: AuditRepository;
  orders: OrderRepository;
  users: UserRepository;
}

/** Sends the normal password-reset email (AuthService). */
export interface PasswordResets {
  requestPasswordReset(email: string): Promise<void>;
}

function toAdminBusinessDto(row: AdminBusinessRow) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    currency: row.currency,
    status: row.status,
    members: row._count.memberships,
    orders: row._count.orders,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminUserDto(row: AdminUserRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    platformRole: row.platformRole,
    status: row.status,
    emailVerified: row.emailVerifiedAt !== null,
    businesses: row._count.memberships,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Platform moderation. Every change is audited with the admin's reason.
 * Suspension is reversible; it locks people out but never deletes data.
 */
export class AdminService {
  constructor(
    private readonly repos: AdminRepos,
    private readonly transaction: TransactionRunner<AdminRepos>,
    private readonly passwordResets: PasswordResets,
  ) {}

  // ─────────────── Businesses ───────────────

  async businessDetail(id: string, now = new Date()) {
    const business = await this.repos.admin.businessDetail(id);
    if (!business) throw new NotFoundError("Business");
    const activity = await this.repos.admin.businessActivity(id, new Date(now.getTime() - 30 * 86_400_000));
    return {
      ...toAdminBusinessDto({ ...business, _count: { memberships: business.memberships.length, orders: business._count.orders } }),
      legalName: business.legalName,
      taxId: business.taxId,
      timezone: business.timezone,
      members: business.memberships.map((m) => ({ userId: m.user.id, fullName: m.user.fullName, email: m.user.email, role: m.role, userStatus: m.user.status })),
      locations: business.locations,
      counts: {
        products: business._count.products,
        activeProducts: activity.activeProducts,
        orders: business._count.orders,
        invoices: business._count.invoices,
        tradeCustomers: business._count.customers,
      },
      ordersByStatus: Object.fromEntries(activity.byStatus.map((row) => [row.status, row._count._all])),
      last30Days: { completedOrders: activity.revenue._count._all, completedRevenue: money(activity.revenue._sum.total ?? 0, business.currency) },
    };
  }

  // ─────────────── Users ───────────────

  async userDetail(id: string) {
    const user = await this.repos.admin.userDetail(id);
    if (!user) throw new NotFoundError("User");
    return {
      ...toAdminUserDto({ ...user, _count: { memberships: user.memberships.length } }),
      phone: user.phone,
      locale: user.locale,
      memberships: user.memberships.map((m) => ({ business: m.business, role: m.role, since: m.createdAt.toISOString() })),
      orders: user._count.orders,
      activeSessions: user.sessions.map((s) => ({
        signedInAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        device: s.userAgent,
        ip: s.ip,
      })),
    };
  }

  /**
   * Grants or removes platform admin rights. Never your own, never the last admin; only active
   * accounts become admins. The new role applies on the person's next request.
   */
  async setPlatformRole(adminId: string, userId: string, platformRole: "ADMIN" | "USER", reason: string) {
    if (adminId === userId) throw new BusinessRuleError("You cannot change your own admin rights", "SELF_MODERATION");
    await this.transaction(async ({ admin, audit }) => {
      const admins = await admin.lockAdmins();
      const user = await admin.findUser(userId);
      if (!user || user.status === "DELETED") throw new NotFoundError("User");
      if (user.platformRole === platformRole) return;
      if (platformRole === "ADMIN" && user.status !== "ACTIVE") throw new BusinessRuleError("Restore the account first", "USER_NOT_ACTIVE");
      if (platformRole === "USER" && admins.filter((id) => id !== userId).length === 0) {
        throw new BusinessRuleError("The platform must keep at least one admin", "LAST_ADMIN");
      }
      await admin.setPlatformRole(userId, platformRole);
      await audit.record({
        actorUserId: adminId,
        action: platformRole === "ADMIN" ? "admin.role_granted" : "admin.role_revoked",
        targetType: "user",
        targetId: userId,
        data: { reason },
      });
    });
  }

  /** Ends every session of the user (they sign in again). */
  async signOutUser(adminId: string, userId: string, reason: string) {
    await this.transaction(async ({ admin, audit }) => {
      const user = await admin.findUser(userId);
      if (!user || user.status === "DELETED") throw new NotFoundError("User");
      await admin.revokeSessions(userId);
      await audit.record({ actorUserId: adminId, action: "admin.user_signed_out", targetType: "user", targetId: userId, data: { reason } });
    });
  }

  /** For people whose verification email never arrived (checked another way, e.g. by phone). */
  async verifyUserEmail(adminId: string, userId: string, reason: string) {
    await this.transaction(async ({ admin, audit, users }) => {
      const user = await admin.findUser(userId);
      if (!user || user.status === "DELETED") throw new NotFoundError("User");
      if (user.emailVerifiedAt) return;
      await users.markEmailVerified(userId, new Date());
      await audit.record({ actorUserId: adminId, action: "admin.user_email_verified", targetType: "user", targetId: userId, data: { reason } });
    });
  }

  /** Sends the user the normal reset link; the admin never sees or sets a password. */
  async sendPasswordReset(adminId: string, userId: string, reason: string) {
    const user = await this.repos.admin.findUser(userId);
    if (!user || user.status === "DELETED") throw new NotFoundError("User");
    if (user.status !== "ACTIVE") throw new BusinessRuleError("Restore the account first", "USER_NOT_ACTIVE");
    await this.repos.audit.record({ actorUserId: adminId, action: "admin.password_reset_sent", targetType: "user", targetId: userId, data: { reason } });
    await this.passwordResets.requestPasswordReset(user.email);
  }

  // ─────────────── Orders and emails ───────────────

  async listOrders(query: PageQuery & { q?: string; status?: OrderStatus; businessId?: string; escalated?: boolean }) {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.admin.orders(filters, { cursor, limit }), (row) => ({
      id: row.id,
      number: row.number,
      business: row.business,
      status: row.status,
      fulfilment: row.fulfilmentType,
      total: money(row.total, row.currency),
      customer: row.contactName,
      escalated: row.escalatedAt !== null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** Read-only: changes to an order are made by its business. */
  async orderDetail(id: string) {
    const found = await this.repos.admin.findOrder(id);
    const order = found && (await this.repos.orders.findById(found.businessId, id));
    if (!order) throw new NotFoundError("Order");
    const business = (await this.repos.admin.findBusiness(order.businessId))!;
    return { ...toStaffOrderDto(order), business: { id: business.id, name: business.name, slug: business.slug } };
  }

  async listEmails(query: PageQuery & { q?: string; status?: EmailStatus }) {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.admin.emails(filters, { cursor, limit }), (row) => ({
      id: row.id,
      to: row.to,
      subject: row.subject,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      nextAttemptAt: row.status === "PENDING" ? row.nextAttemptAt.toISOString() : null,
      sentAt: row.sentAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** A waiting email goes out at the worker's next tick. Final emails (sent, failed) keep no content to resend. */
  async retryEmail(id: string) {
    if (!(await this.repos.admin.retryEmail(id))) throw new BusinessRuleError("Only waiting emails can be retried", "EMAIL_NOT_WAITING");
  }

  async listBusinesses(query: PageQuery & { q?: string; status?: BusinessStatus }) {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.admin.businesses(filters, { cursor, limit }), toAdminBusinessDto);
  }

  async listUsers(query: PageQuery & { q?: string; status?: UserStatus }) {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.admin.users(filters, { cursor, limit }), toAdminUserDto);
  }

  async setBusinessStatus(adminId: string, businessId: string, status: BusinessStatus, reason: string) {
    await this.transaction(async ({ admin, audit }) => {
      const business = await admin.findBusiness(businessId);
      if (!business) throw new NotFoundError("Business");
      if (business.status === status) return;
      await admin.setBusinessStatus(businessId, status);
      await audit.record({
        businessId,
        actorUserId: adminId,
        action: status === "SUSPENDED" ? "admin.business_suspended" : "admin.business_restored",
        targetType: "business",
        targetId: businessId,
        data: { reason },
      });
    });
  }

  async setUserStatus(adminId: string, userId: string, status: "ACTIVE" | "SUSPENDED", reason: string) {
    if (adminId === userId) throw new BusinessRuleError("You cannot change your own account status", "SELF_MODERATION");

    await this.transaction(async ({ admin, audit }) => {
      const user = await admin.findUser(userId);
      if (!user || user.status === "DELETED") throw new NotFoundError("User");
      if (user.platformRole === "ADMIN") {
        throw new BusinessRuleError("Remove admin rights before suspending an admin", "TARGET_IS_ADMIN");
      }
      if (user.status === status) return;

      await admin.setUserStatus(userId, status);
      if (status === "SUSPENDED") await admin.revokeSessions(userId);
      await audit.record({
        actorUserId: adminId,
        action: status === "SUSPENDED" ? "admin.user_suspended" : "admin.user_restored",
        targetType: "user",
        targetId: userId,
        data: { reason },
      });
    });
  }

  async stats(now = new Date()) {
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const week = new Date(now.getTime() - 7 * 86_400_000);
    const { users, businesses, orders, revenue, newUsers, newBusinesses, escalated, waitingEmails, failedEmails, suspendedBusinesses } =
      await this.repos.admin.stats(since, week);
    return {
      activeUsers: users,
      activeBusinesses: businesses,
      suspendedBusinesses,
      last7Days: { newUsers, newBusinesses, failedEmails },
      now: { escalatedOrders: escalated, waitingEmails },
      last30Days: {
        ordersByStatus: Object.fromEntries(orders.map((row) => [row.status, row._count._all])),
        completedRevenue: revenue.map((row) => ({
          ...money(row._sum.total ?? 0, row.currency),
          orders: row._count._all,
        })),
      },
    };
  }

  async auditLog(query: PageQuery & { businessId?: string; actorUserId?: string; targetId?: string; action?: string }) {
    const { cursor, limit, ...filters } = query;
    return mapPage(await this.repos.audit.list(filters, { cursor, limit }), toAuditDto);
  }
}
