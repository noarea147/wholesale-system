import { pino, type Logger } from "pino";
import type { Env } from "../config/env.js";

export type { Logger };

export function createLogger(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): Logger {
  return pino({
    level: env.LOG_LEVEL,
    // Never let credentials reach the logs, whatever a caller passes in.
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "*.password",
        "*.passwordHash",
        "*.refreshToken",
        "*.token",
      ],
      censor: "[redacted]",
    },
    transport: env.NODE_ENV === "development" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
  });
}
