import type { Session } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export interface CreateSessionData {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
  ip: string | null;
}

export class SessionRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: CreateSessionData): Promise<Session> {
    return this.db.session.create({ data });
  }

  findByTokenHash(tokenHash: string): Promise<Session | null> {
    return this.db.session.findUnique({ where: { tokenHash } });
  }

  async isActive(id: string, now = new Date()): Promise<boolean> {
    const count = await this.db.session.count({ where: { id, revokedAt: null, expiresAt: { gt: now } } });
    return count === 1;
  }

  findById(id: string): Promise<Session | null> {
    return this.db.session.findUnique({ where: { id } });
  }

  /** Atomically revokes the session; returns false if it was already revoked (lost a race). */
  async revokeIfActive(id: string, now = new Date()): Promise<boolean> {
    const { count } = await this.db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
    return count === 1;
  }

  /** Like revokeIfActive, but records that the token was exchanged (refresh) rather than withdrawn. */
  async rotateIfActive(id: string, now = new Date()): Promise<boolean> {
    const { count } = await this.db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now, rotatedAt: now } });
    return count === 1;
  }

  async hasActiveInFamily(familyId: string, now = new Date()): Promise<boolean> {
    return (await this.db.session.count({ where: { familyId, revokedAt: null, expiresAt: { gt: now } } })) > 0;
  }

  /** Security revocations also end any retry grace of already-exchanged tokens. */
  async revokeFamily(familyId: string, now = new Date()): Promise<void> {
    await this.db.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now } });
    await this.db.session.updateMany({ where: { familyId, rotatedAt: { not: null } }, data: { rotatedAt: null } });
  }

  async revokeAllForUser(userId: string, options: { exceptSessionId?: string } = {}, now = new Date()): Promise<void> {
    await this.db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}),
      },
      data: { revokedAt: now },
    });
    await this.db.session.updateMany({ where: { userId, rotatedAt: { not: null } }, data: { rotatedAt: null } });
  }
}
