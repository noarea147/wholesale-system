import type { ClientRateLimitInfo, Options, Store } from "express-rate-limit";
import type { Db } from "../lib/db.js";

/**
 * express-rate-limit store in PostgreSQL, so every API instance counts together. One atomic
 * upsert per hit: a new window starts when the previous one has expired. Rows of expired
 * windows are swept by the worker (cleanupRateLimits).
 */
export class PostgresRateLimitStore implements Store {
  private windowMs = 60_000;

  constructor(
    private readonly db: Db,
    readonly prefix: string,
  ) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const [row] = await this.db.$queryRaw<{ hits: number; resetAt: Date }[]>`
      INSERT INTO rate_limits (key, hits, reset_at)
      VALUES (${this.prefix + key}, 1, (now() AT TIME ZONE 'UTC') + ${this.windowMs} * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN rate_limits.reset_at <= (now() AT TIME ZONE 'UTC') THEN 1 ELSE rate_limits.hits + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= (now() AT TIME ZONE 'UTC')
                        THEN (now() AT TIME ZONE 'UTC') + ${this.windowMs} * interval '1 millisecond' ELSE rate_limits.reset_at END
      RETURNING hits, reset_at AS "resetAt"`;
    return { totalHits: row!.hits, resetTime: row!.resetAt };
  }

  async decrement(key: string): Promise<void> {
    await this.db.$executeRaw`UPDATE rate_limits SET hits = greatest(hits - 1, 0) WHERE key = ${this.prefix + key}`;
  }

  async resetKey(key: string): Promise<void> {
    await this.db.$executeRaw`DELETE FROM rate_limits WHERE key = ${this.prefix + key}`;
  }
}

/** Worker: forget windows that ended. */
export async function cleanupRateLimits(db: Db): Promise<number> {
  return db.$executeRaw`DELETE FROM rate_limits WHERE reset_at < (now() AT TIME ZONE 'UTC') - interval '1 hour'`;
}
