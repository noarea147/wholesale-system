import type { OutboxEmail } from "@prisma/client";
import type { Logger } from "../../lib/logger.js";
import type { EmailOutboxRepository } from "./email-outbox.repository.js";
import type { Mailer } from "./mailer.js";

const MAX_ATTEMPTS = 5;

/**
 * Sends outbox emails. `deliverNow` is called by the API right after the transaction that
 * queued them commits (so users get their email immediately); `deliverDue` is the worker's
 * safety net for anything that failed or was never attempted. Neither ever throws.
 */
export class EmailDeliveryService {
  constructor(
    private readonly outbox: EmailOutboxRepository,
    private readonly mailer: Mailer,
    private readonly logger: Logger,
  ) {}

  async deliverNow(ids: string[], now = new Date()): Promise<void> {
    if (ids.length === 0) return;
    try {
      for (const email of await this.outbox.claim(now, { ids, limit: ids.length })) await this.send(email, now);
    } catch (error) {
      this.logger.error({ err: error }, "Immediate email delivery failed; the worker will retry");
    }
  }

  async deliverDue(now = new Date(), limit = 50): Promise<number> {
    const emails = await this.outbox.claim(now, { limit });
    for (const email of emails) await this.send(email, now);
    return emails.length;
  }

  private async send(email: OutboxEmail, now: Date): Promise<void> {
    try {
      await this.mailer.send({ to: email.to, subject: email.subject, html: email.html, text: email.text, replyTo: email.replyTo });
      await this.outbox.markSent(email.id, now);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({ emailId: email.id, attempts: email.attempts, err: error }, "Email delivery failed");
      if (email.attempts >= MAX_ATTEMPTS) await this.outbox.markFailed(email.id, message);
      else await this.outbox.markRetry(email.id, new Date(now.getTime() + 2 ** (email.attempts - 1) * 60_000), message);
    }
  }
}
