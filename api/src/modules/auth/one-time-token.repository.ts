import type { OneTimeToken, TokenPurpose } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export class OneTimeTokenRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: {
    userId: string;
    purpose: TokenPurpose;
    tokenHash: string;
    expiresAt: Date;
    payload?: Record<string, string>;
  }): Promise<OneTimeToken> {
    return this.db.oneTimeToken.create({ data });
  }

  /**
   * Marks a valid token as used and returns it. Returns null when the token is
   * unknown, expired, already used, or meant for another purpose. The conditional
   * update makes double-spending impossible even under concurrent requests.
   */
  async consume(tokenHash: string, purpose: TokenPurpose, now = new Date()): Promise<OneTimeToken | null> {
    const { count } = await this.db.oneTimeToken.updateMany({
      where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count !== 1) return null;
    return this.db.oneTimeToken.findUnique({ where: { tokenHash } });
  }

  /** Invalidates outstanding tokens so only the most recent email link works. */
  async invalidateAll(userId: string, purpose: TokenPurpose, now = new Date()): Promise<void> {
    await this.db.oneTimeToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } });
  }
}
