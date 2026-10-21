import type { Notification, NotificationType, Prisma, PushStatus } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { utc } from "../../lib/sql.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

/** What a notification points to, so apps can open the right screen. Stored as JSON. */
export type NotificationLink = {
  orderId?: string;
  businessId?: string;
  locationId?: string;
  applicationId?: string;
  variantId?: string;
  status?: string;
};

export interface NewNotification {
  userId: string;
  businessId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  data: NotificationLink;
}

export interface PushJob {
  id: string;
  userId: string;
  title: string;
  body: string;
  data: Prisma.JsonValue;
  pushAttempts: number;
}

export class NotificationRepository {
  constructor(private readonly db: Db | Tx) {}

  async createMany(notifications: NewNotification[]): Promise<void> {
    if (notifications.length === 0) return;
    await this.db.notification.createMany({ data: notifications });
  }

  /** Who works an order at a location: owners and managers, plus staff assigned to that location. */
  async recipientsForLocation(businessId: string, locationId: string): Promise<{ userId: string; locale: string }[]> {
    return this.db.$queryRaw<{ userId: string; locale: string }[]>`
      SELECT m.user_id AS "userId", u.locale FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.business_id = ${businessId}::uuid AND u.status = 'ACTIVE'
        AND (m.role IN ('OWNER', 'MANAGER')
             OR EXISTS (SELECT 1 FROM location_members lm
                        WHERE lm.location_id = ${locationId}::uuid AND lm.user_id = m.user_id))`;
  }

  async managers(businessId: string): Promise<{ userId: string; locale: string }[]> {
    const rows = await this.db.membership.findMany({
      where: { businessId, role: { in: ["OWNER", "MANAGER"] }, user: { status: "ACTIVE" } },
      select: { userId: true, user: { select: { locale: true } } },
    });
    return rows.map((row) => ({ userId: row.userId, locale: row.user.locale }));
  }

  findById(id: string): Promise<Notification | null> {
    return this.db.notification.findUnique({ where: { id } });
  }

  async listForUser(userId: string, filters: { unreadOnly?: boolean }, page: PageQuery): Promise<Page<Notification>> {
    const rows = await this.db.notification.findMany({
      where: { userId, ...(filters.unreadOnly ? { readAt: null } : {}) },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  async countUnread(userId: string): Promise<number> {
    return this.db.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string, at = new Date()): Promise<boolean> {
    const { count } = await this.db.notification.updateMany({ where: { id, userId }, data: { readAt: at } });
    return count === 1;
  }

  async markAllRead(userId: string, at = new Date()): Promise<void> {
    await this.db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: at } });
  }

  // ─────────────── Push outbox (worker) ───────────────

  /**
   * Claims due push jobs with a lease: their next attempt moves 2 minutes ahead, so another
   * worker skips them (SKIP LOCKED) and a crashed worker's jobs come back automatically.
   */
  claimPushJobs(limit: number, now = new Date()): Promise<PushJob[]> {
    return this.db.$queryRaw<PushJob[]>`
      UPDATE notifications SET push_attempts = push_attempts + 1, next_push_at = ${utc(now)} + interval '2 minutes'
      WHERE id IN (
        SELECT id FROM notifications
        WHERE push_status = 'PENDING' AND next_push_at <= ${utc(now)}
        ORDER BY next_push_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, user_id AS "userId", title, body, data, push_attempts AS "pushAttempts"`;
  }

  async setPushResult(id: string, status: PushStatus, retryAt?: Date): Promise<void> {
    await this.db.notification.update({
      where: { id },
      data: { pushStatus: status, ...(retryAt ? { nextPushAt: retryAt } : {}) },
    });
  }
}
