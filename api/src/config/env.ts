import { z } from "zod";
import { LOCALES } from "../lib/locale.js";

const csv = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );

/** `KEY=` in an env file means "not set", not "set to an empty (invalid) value". */
const optionalUrl = z.preprocess((value) => (value === "" ? undefined : value), z.url().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    /** Proxies in front of the API (load balancer = 1; CDN + load balancer = 2). Decides the client IP. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    /** Where sensitive rate-limit counters live: this process ("memory") or shared ("postgres", for several API instances). */
    RATE_LIMIT_STORE: z.enum(["memory", "postgres"]).default("memory"),
    /** Language for people whose browser/phone sends no supported Accept-Language. */
    DEFAULT_LOCALE: z.enum(LOCALES).default("fr"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

    DATABASE_URL: z.url(),
    CORS_ORIGINS: csv,
    APP_URL: z.url(),

    JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

    MAIL_DRIVER: z.enum(["console", "smtp"]).default("console"),
    MAIL_FROM: z.string().min(1),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(465),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),

    // Push notifications: "console" logs them (dev), "expo" sends them through Expo.
    PUSH_DRIVER: z.enum(["console", "expo"]).default("console"),
    EXPO_ACCESS_TOKEN: z.string().optional(),

    /** Enables GET /metrics for a Prometheus scraper presenting this bearer token (≥ 32 chars). */
    METRICS_TOKEN: z.preprocess((value) => (value === "" ? undefined : value), z.string().min(32).optional()),

    // Error tracking (optional): unexpected failures go to Sentry when set.
    SENTRY_DSN: optionalUrl,
    /** Build identifier (e.g. git SHA) attached to error reports. */
    RELEASE: z.preprocess((value) => (value === "" ? undefined : value), z.string().max(100).optional()),

    // Background worker
    WORKER_POLL_SECONDS: z.coerce.number().int().min(1).max(300).default(15),

    // Media: where NEW uploads go ("none" disables uploads). Keep a previous provider's
    // credentials configured after switching, so its images can still be cleaned up.
    MEDIA_DRIVER: z.enum(["none", "cloudinary", "cloudinary-unsigned", "s3"]).default("none"),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    /** Only for MEDIA_DRIVER=cloudinary-unsigned (testing; refused in production). */
    CLOUDINARY_UPLOAD_PRESET: z.string().optional(),
    CLOUDINARY_UPLOAD_FOLDER: z.preprocess((value) => (value === "" ? undefined : value), z.string().optional()),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default("auto"),
    S3_ENDPOINT: optionalUrl,
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_PUBLIC_URL: optionalUrl,
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    if (env.MAIL_DRIVER === "smtp" && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD)) {
      ctx.addIssue({ code: "custom", message: "SMTP_HOST, SMTP_USER and SMTP_PASSWORD are required when MAIL_DRIVER=smtp" });
    }
    if (env.NODE_ENV === "production" && env.MAIL_DRIVER === "console") {
      ctx.addIssue({ code: "custom", message: "MAIL_DRIVER=console is not allowed in production" });
    }
    if (env.MEDIA_DRIVER === "cloudinary" && !(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET)) {
      ctx.addIssue({ code: "custom", message: "MEDIA_DRIVER=cloudinary needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET" });
    }
    if (env.MEDIA_DRIVER === "cloudinary-unsigned") {
      if (env.NODE_ENV === "production") {
        ctx.addIssue({ code: "custom", message: "MEDIA_DRIVER=cloudinary-unsigned lets anyone upload to the account; it is not allowed in production" });
      }
      if (!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_UPLOAD_PRESET)) {
        ctx.addIssue({ code: "custom", message: "MEDIA_DRIVER=cloudinary-unsigned needs CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET" });
      }
    }
    if (env.MEDIA_DRIVER === "s3" && !(env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_PUBLIC_URL)) {
      ctx.addIssue({ code: "custom", message: "MEDIA_DRIVER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and S3_PUBLIC_URL" });
    }
    if (env.NODE_ENV === "production" && env.PUSH_DRIVER === "console") {
      ctx.addIssue({ code: "custom", message: "PUSH_DRIVER=console is not allowed in production" });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup. Fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join("\n")}`);
  }
  return Object.freeze(result.data);
}
