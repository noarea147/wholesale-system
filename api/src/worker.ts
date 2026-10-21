import { loadEnv } from "./config/env.js";
import { createContainer } from "./container.js";
import { createDb } from "./lib/db.js";
import { createLogger } from "./lib/logger.js";
import { createMailer } from "./modules/mail/mailer.js";
import { createPushSender } from "./modules/notifications/push-sender.js";
import { createMediaRegistry } from "./modules/media/storage/media-registry.js";
import { createErrorReporter } from "./lib/error-reporter.js";

/**
 * Background worker: a separate process from the same codebase.
 * Every WORKER_POLL_SECONDS it
 *   1. re-routes or escalates orders whose location did not confirm in time,
 *   2. delivers pending push notifications,
 *   3. retries emails that could not be sent right away,
 *   4. expires abandoned uploads and deletes images no product uses.
 * Safe to run several copies: work is claimed with FOR UPDATE SKIP LOCKED.
 */
const env = loadEnv();
const logger = createLogger(env).child({ process: "worker" });
const db = createDb(env.DATABASE_URL);
const errors = createErrorReporter(env);
const { jobs } = createContainer({
  env,
  db,
  logger,
  mailer: createMailer(env, logger),
  pushSender: createPushSender(env, logger),
  media: createMediaRegistry(env),
  errors,
});

let running = true;
let wake: (() => void) | null = null;

async function tick(): Promise<void> {
  const now = new Date();
  const dispatched = await jobs.dispatch.processDue(now);
  const lowStock = await jobs.lowStock.check(); // before pushes: its alerts go out this round
  const pushed = await jobs.push.deliverDue(now);
  const emailed = await jobs.emails.deliverDue(now);
  const media = await jobs.media.cleanup(now);
  await jobs.rateLimits.cleanup();
  if (dispatched || lowStock || pushed || emailed || media.expired || media.deleted) {
    logger.info({ dispatched, lowStock, pushed, emailed, media }, "Worker tick");
  }
}

async function loop(): Promise<void> {
  logger.info({ pollSeconds: env.WORKER_POLL_SECONDS }, "Worker started");
  while (running) {
    try {
      await tick();
    } catch (error) {
      logger.error({ err: error }, "Worker tick failed");
      errors.capture(error, { process: "worker" });
    }
    await new Promise<void>((resolve) => {
      wake = resolve;
      setTimeout(resolve, env.WORKER_POLL_SECONDS * 1000);
    });
  }
  await errors.flush(2_000);
  await db.$disconnect();
  logger.info("Worker stopped");
}

/** Finish the current tick, then exit. */
function shutdown(signal: string) {
  logger.info({ signal }, "Worker shutting down");
  running = false;
  wake?.();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

await loop();
