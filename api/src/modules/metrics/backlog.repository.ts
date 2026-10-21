import type { Db } from "../../lib/db.js";
import { utc } from "../../lib/sql.js";

export interface Backlog {
  emailsPending: number;
  emailsFailed: number;
  oldestPendingEmailSeconds: number;
  pushesPending: number;
  pushesFailed: number;
  ordersOverdueForConfirmation: number;
  ordersEscalated: number;
}

/**
 * Queue depths that reveal a stuck worker or a broken provider. Read at scrape time
 * (one cheap query), so they are correct whichever process does the work.
 */
export class BacklogRepository {
  constructor(private readonly db: Db) {}

  async read(now = new Date()): Promise<Backlog> {
    const [row] = await this.db.$queryRaw<
      {
        emailsPending: number;
        emailsFailed: number;
        oldestPendingEmailSeconds: number | null;
        pushesPending: number;
        pushesFailed: number;
        ordersOverdue: number;
        ordersEscalated: number;
      }[]
    >`
      SELECT
        (SELECT count(*)::int FROM outbox_emails WHERE status = 'PENDING') AS "emailsPending",
        (SELECT count(*)::int FROM outbox_emails WHERE status = 'FAILED') AS "emailsFailed",
        (SELECT extract(epoch FROM ${utc(now)} - min(created_at))::int FROM outbox_emails WHERE status = 'PENDING') AS "oldestPendingEmailSeconds",
        (SELECT count(*)::int FROM notifications WHERE push_status = 'PENDING') AS "pushesPending",
        (SELECT count(*)::int FROM notifications WHERE push_status = 'FAILED') AS "pushesFailed",
        (SELECT count(*)::int FROM orders WHERE status = 'PENDING' AND escalated_at IS NULL AND confirm_deadline < ${utc(now)}) AS "ordersOverdue",
        (SELECT count(*)::int FROM orders WHERE status = 'PENDING' AND escalated_at IS NOT NULL) AS "ordersEscalated"`;
    return {
      emailsPending: row!.emailsPending,
      emailsFailed: row!.emailsFailed,
      oldestPendingEmailSeconds: row!.oldestPendingEmailSeconds ?? 0,
      pushesPending: row!.pushesPending,
      pushesFailed: row!.pushesFailed,
      ordersOverdueForConfirmation: row!.ordersOverdue,
      ordersEscalated: row!.ordersEscalated,
    };
  }
}
