import type { OutboxEmail } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { utc } from "../../lib/sql.js";
import type { Tx } from "../../lib/transaction.js";
import type { MailMessage } from "./mailer.js";

const ERASED = "[content erased after delivery]";

export class EmailOutboxRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Call inside the transaction that causes the email. Returns the outbox ID to deliver after commit. */
  async enqueue(message: MailMessage): Promise<string> {
    const email = await this.db.outboxEmail.create({ data: message, select: { id: true } });
    return email.id;
  }

  /**
   * Claims pending emails (all due ones, or only `ids`) with a 2-minute lease, skipping rows
   * another process is already sending. A crashed sender's emails come back after the lease.
   */
  claim(now: Date, options: { ids?: string[]; limit: number }): Promise<OutboxEmail[]> {
    const ids = options.ids ?? null;
    return this.db.$queryRaw<OutboxEmail[]>`
      UPDATE outbox_emails SET attempts = attempts + 1, next_attempt_at = ${utc(now)} + interval '2 minutes'
      WHERE id IN (
        SELECT id FROM outbox_emails
        WHERE status = 'PENDING'
          AND (${ids}::uuid[] IS NULL OR id = ANY(${ids}::uuid[]))
          AND (${ids}::uuid[] IS NOT NULL OR next_attempt_at <= ${utc(now)})
        ORDER BY next_attempt_at
        LIMIT ${options.limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "to", subject, html, text, reply_to AS "replyTo", status, attempts,
                next_attempt_at AS "nextAttemptAt", last_error AS "lastError", sent_at AS "sentAt", created_at AS "createdAt"`;
  }

  /** Sent: the content (which may hold sign-in or reset links) is erased. */
  async markSent(id: string, at: Date): Promise<void> {
    await this.db.outboxEmail.update({ where: { id }, data: { status: "SENT", sentAt: at, html: ERASED, text: ERASED, replyTo: null } });
  }

  async markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void> {
    await this.db.outboxEmail.update({ where: { id }, data: { nextAttemptAt, lastError: error.slice(0, 500) } });
  }

  /** Given up: also erased, the links inside would be stale anyway. */
  async markFailed(id: string, error: string): Promise<void> {
    await this.db.outboxEmail.update({
      where: { id },
      data: { status: "FAILED", lastError: error.slice(0, 500), html: ERASED, text: ERASED, replyTo: null },
    });
  }
}
