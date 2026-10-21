import { existsSync, readdirSync } from "node:fs";
import type { Db } from "../../lib/db.js";

export interface Readiness {
  ready: boolean;
  checks: { database: "ok" | "down"; migrations: "ok" | "pending" | "unknown" };
  pendingMigrations?: string[];
}

/**
 * Liveness: the process runs (no dependencies, so a database blip never gets a healthy
 * process killed). Readiness: the database answers AND every migration shipped with this
 * build is applied — new code is never routed to an old schema.
 */
export class HealthService {
  private readonly expected: string[] | null;

  constructor(
    private readonly db: Db,
    migrationsDir: string,
  ) {
    this.expected = existsSync(migrationsDir)
      ? readdirSync(migrationsDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort()
      : null;
  }

  async readiness(): Promise<Readiness> {
    let applied: string[];
    try {
      const rows = await this.db.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      applied = rows.map((row) => row.migration_name);
    } catch {
      return { ready: false, checks: { database: "down", migrations: "unknown" } };
    }

    if (!this.expected) return { ready: true, checks: { database: "ok", migrations: "unknown" } };
    const pending = this.expected.filter((name) => !applied.includes(name));
    return pending.length === 0
      ? { ready: true, checks: { database: "ok", migrations: "ok" } }
      : { ready: false, checks: { database: "ok", migrations: "pending" }, pendingMigrations: pending };
  }
}
