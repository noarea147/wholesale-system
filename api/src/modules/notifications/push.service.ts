import type { Logger } from "../../lib/logger.js";
import type { NotificationRepository } from "./notification.repository.js";
import type { PushDeviceRepository } from "./push-device.repository.js";
import type { PushSender } from "./push-sender.js";

const MAX_ATTEMPTS = 5;

/**
 * Delivers pending notifications to phones. Run by the worker.
 * A notification counts as SENT if at least one of the user's devices accepted it;
 * failures retry with exponential backoff (1, 2, 4, 8 minutes) and give up after 5 attempts.
 */
export class PushService {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly devices: PushDeviceRepository,
    private readonly sender: PushSender,
    private readonly logger: Logger,
  ) {}

  async deliverDue(now = new Date(), limit = 50): Promise<number> {
    const jobs = await this.notifications.claimPushJobs(limit, now);

    for (const job of jobs) {
      const tokens = await this.devices.tokensFor(job.userId);
      if (tokens.length === 0) {
        await this.notifications.setPushResult(job.id, "SKIPPED");
        continue;
      }

      try {
        const results = await this.sender.send(
          tokens.map((to) => ({ to, title: job.title, body: job.body, data: job.data })),
        );
        await this.devices.removeTokens(tokens.filter((_, i) => results[i]?.invalidToken));
        if (results.some((result) => result.ok)) {
          await this.notifications.setPushResult(job.id, "SENT");
          continue;
        }
        await this.retryOrFail(job.id, job.pushAttempts, now);
      } catch (error) {
        this.logger.warn({ err: error, notificationId: job.id }, "Push delivery failed");
        await this.retryOrFail(job.id, job.pushAttempts, now);
      }
    }
    return jobs.length;
  }

  private async retryOrFail(id: string, attempts: number, now: Date): Promise<void> {
    if (attempts >= MAX_ATTEMPTS) {
      await this.notifications.setPushResult(id, "FAILED");
      return;
    }
    const backoffMinutes = 2 ** (attempts - 1);
    await this.notifications.setPushResult(id, "PENDING", new Date(now.getTime() + backoffMinutes * 60_000));
  }
}
