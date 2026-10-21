import type { BusinessStatus, EmailStatus, OrderStatus, PlatformRole, Prisma, UserStatus } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export type AdminBusinessRow = Prisma.BusinessGetPayload<{ include: { _count: { select: { memberships: true; orders: true } } } }>;
export type AdminUserRow = Prisma.UserGetPayload<{ include: { _count: { select: { memberships: true } } } }>;

/** Cross-tenant queries. Only the admin module may use this repository. */
export class AdminRepository {
  constructor(private readonly db: Db | Tx) {}

  async businesses(filters: { q?: string; status?: BusinessStatus }, page: PageQuery): Promise<Page<AdminBusinessRow>> {
    const rows = await this.db.business.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.q
          ? { OR: [{ name: { contains: filters.q, mode: "insensitive" } }, { slug: { contains: filters.q, mode: "insensitive" } }] }
          : {}),
      },
      include: { _count: { select: { memberships: true, orders: true } } },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  async users(filters: { q?: string; status?: UserStatus }, page: PageQuery): Promise<Page<AdminUserRow>> {
    const rows = await this.db.user.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : { status: { not: "DELETED" } }),
        ...(filters.q
          ? { OR: [{ email: { contains: filters.q, mode: "insensitive" } }, { fullName: { contains: filters.q, mode: "insensitive" } }] }
          : {}),
      },
      include: { _count: { select: { memberships: true } } },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  findBusiness(id: string) {
    return this.db.business.findUnique({ where: { id } });
  }

  findUser(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }

  async setBusinessStatus(id: string, status: BusinessStatus): Promise<void> {
    await this.db.business.update({ where: { id }, data: { status } });
  }

  async setUserStatus(id: string, status: UserStatus): Promise<void> {
    await this.db.user.update({ where: { id }, data: { status } });
  }

  async revokeSessions(userId: string, at = new Date()): Promise<void> {
    await this.db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at } });
  }

  /** One business, for the admin's detail page: its people, places and activity. */
  businessDetail(id: string) {
    return this.db.business.findUnique({
      where: { id },
      include: {
        memberships: { include: { user: { select: { id: true, email: true, fullName: true, status: true } } }, orderBy: { createdAt: "asc" } },
        locations: { select: { id: true, name: true, type: true, status: true, city: true, sellsOnline: true }, orderBy: { name: "asc" } },
        _count: { select: { products: true, orders: true, invoices: true, customers: true } },
      },
    });
  }

  async businessActivity(id: string, since: Date) {
    const [byStatus, revenue, activeProducts] = await Promise.all([
      this.db.order.groupBy({ by: ["status"], where: { businessId: id }, _count: { _all: true } }),
      this.db.order.aggregate({ where: { businessId: id, status: "COMPLETED", createdAt: { gte: since } }, _sum: { total: true }, _count: { _all: true } }),
      this.db.product.count({ where: { businessId: id, status: "ACTIVE" } }),
    ]);
    return { byStatus, revenue, activeProducts };
  }

  /** One user, for the admin's detail page: memberships, orders and sign-ins (never secrets). */
  userDetail(id: string) {
    return this.db.user.findUnique({
      where: { id },
      include: {
        memberships: { include: { business: { select: { id: true, name: true, slug: true, status: true } } }, orderBy: { createdAt: "asc" } },
        sessions: {
          where: { revokedAt: null, rotatedAt: null },
          select: { createdAt: true, expiresAt: true, userAgent: true, ip: true },
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        _count: { select: { orders: true } },
      },
    });
  }

  /** Locks the active admins' rows: two admins removing each other at once cannot leave none. */
  async lockAdmins(): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE platform_role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`;
    return rows.map((row) => row.id);
  }

  async setPlatformRole(id: string, platformRole: PlatformRole): Promise<void> {
    await this.db.user.update({ where: { id }, data: { platformRole } });
  }

  /** Every order on the platform, newest first: by number, customer name or phone. */
  async orders(filters: { q?: string; status?: OrderStatus; businessId?: string; escalated?: boolean }, page: PageQuery) {
    const number = filters.q && /^\d{1,9}$/.test(filters.q) ? Number(filters.q) : undefined;
    const rows = await this.db.order.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.businessId ? { businessId: filters.businessId } : {}),
        ...(filters.escalated ? { escalatedAt: { not: null }, status: { notIn: ["COMPLETED", "CANCELLED"] } } : {}),
        ...(filters.q
          ? {
              OR: [
                ...(number !== undefined ? [{ number }] : []),
                { contactName: { contains: filters.q, mode: "insensitive" as const } },
                { contactPhone: { contains: filters.q } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        number: true,
        status: true,
        fulfilmentType: true,
        total: true,
        currency: true,
        contactName: true,
        escalatedAt: true,
        createdAt: true,
        business: { select: { id: true, name: true } },
      },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  findOrder(id: string) {
    return this.db.order.findUnique({ where: { id }, select: { id: true, businessId: true } });
  }

  /** The email queue: what was sent, what is waiting, what failed and why (content is erased once final). */
  async emails(filters: { status?: EmailStatus; q?: string }, page: PageQuery) {
    const rows = await this.db.outboxEmail.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.q ? { OR: [{ to: { contains: filters.q, mode: "insensitive" } }, { subject: { contains: filters.q, mode: "insensitive" } }] } : {}),
      },
      select: { id: true, to: true, subject: true, status: true, attempts: true, lastError: true, nextAttemptAt: true, sentAt: true, createdAt: true },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  /** A waiting email is tried again at the next worker tick (or now). */
  async retryEmail(id: string, at = new Date()): Promise<boolean> {
    const { count } = await this.db.outboxEmail.updateMany({ where: { id, status: "PENDING" }, data: { nextAttemptAt: at } });
    return count === 1;
  }

  /** Platform health at a glance. Order totals are per currency: amounts in different currencies never add up. */
  async stats(since: Date, week: Date) {
    const [users, businesses, orders, revenue, newUsers, newBusinesses, escalated, waitingEmails, failedEmails, suspendedBusinesses] = await Promise.all([
      this.db.user.count({ where: { status: "ACTIVE" } }),
      this.db.business.count({ where: { status: "ACTIVE" } }),
      this.db.order.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
      this.db.order.groupBy({
        by: ["currency"],
        where: { createdAt: { gte: since }, status: "COMPLETED" },
        _sum: { total: true },
        _count: { _all: true },
      }),
      this.db.user.count({ where: { createdAt: { gte: week }, status: { not: "DELETED" } } }),
      this.db.business.count({ where: { createdAt: { gte: week } } }),
      this.db.order.count({ where: { escalatedAt: { not: null }, status: { notIn: ["COMPLETED", "CANCELLED"] } } }),
      this.db.outboxEmail.count({ where: { status: "PENDING" } }),
      this.db.outboxEmail.count({ where: { status: "FAILED", createdAt: { gte: week } } }),
      this.db.business.count({ where: { status: "SUSPENDED" } }),
    ]);
    return { users, businesses, orders, revenue, newUsers, newBusinesses, escalated, waitingEmails, failedEmails, suspendedBusinesses };
  }
}
