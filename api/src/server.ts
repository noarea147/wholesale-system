import { createServer } from "node:http";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createContainer } from "./container.js";
import { createDb } from "./lib/db.js";
import { createLogger } from "./lib/logger.js";
import { createMailer } from "./modules/mail/mailer.js";
import { createPushSender } from "./modules/notifications/push-sender.js";
import { createMediaRegistry } from "./modules/media/storage/media-registry.js";
import { RealtimeGateway } from "./realtime/gateway.js";
import { createErrorReporter } from "./lib/error-reporter.js";

const env = loadEnv();
const logger = createLogger(env);
const db = createDb(env.DATABASE_URL);

const container = createContainer({
  env,
  db,
  logger,
  mailer: createMailer(env, logger),
  pushSender: createPushSender(env, logger),
  media: createMediaRegistry(env),
  errors: createErrorReporter(env),
});
const app = createApp({ env, logger, container });
const server = createServer(app);
const realtime = new RealtimeGateway(server, {
  databaseUrl: env.DATABASE_URL,
  corsOrigins: env.CORS_ORIGINS,
  logger,
  ...container.realtime,
});

await realtime.start();
server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "API listening");
});

/** Stop accepting connections, let in-flight requests finish, then close the DB pool. */
function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down");
  const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
  void realtime.stop().finally(() => {
    server.close(async () => {
      await db.$disconnect();
      clearTimeout(forceExit);
      process.exit(0);
    });
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "Unhandled promise rejection");
  container.errors.capture(reason, { process: "api" });
  void container.errors.flush(2_000).finally(() => shutdown("unhandledRejection"));
});
