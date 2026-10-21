import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export class PushDeviceRepository {
  constructor(private readonly db: Db | Tx) {}

  /** A token belongs to whoever registered it last (a shared tablet changing hands). */
  async register(userId: string, token: string, platform: string, now = new Date()): Promise<void> {
    await this.db.pushDevice.upsert({
      where: { token },
      create: { userId, token, platform, lastSeenAt: now },
      update: { userId, platform, lastSeenAt: now },
    });
  }

  async remove(userId: string, token: string): Promise<void> {
    await this.db.pushDevice.deleteMany({ where: { userId, token } });
  }

  async removeTokens(tokens: string[]): Promise<void> {
    if (tokens.length > 0) await this.db.pushDevice.deleteMany({ where: { token: { in: tokens } } });
  }

  async tokensFor(userId: string): Promise<string[]> {
    const devices = await this.db.pushDevice.findMany({ where: { userId }, select: { token: true } });
    return devices.map((device) => device.token);
  }
}
