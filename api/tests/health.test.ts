import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src/lib/db.js";
import { HealthService } from "../src/modules/health/health.service.js";
import { buildTestApp, db } from "./helpers.js";

const { http } = buildTestApp({ rateLimits: true });
const MIGRATIONS = join(import.meta.dirname, "../prisma/migrations");

afterAll(() => db.$disconnect());

describe("health checks", () => {
  it("liveness answers without touching dependencies; readiness confirms database and schema", async () => {
    await http().get("/health/live").expect(200);
    const ready = await http().get("/health/ready").expect(200);
    expect(ready.body.data).toMatchObject({ status: "ok", ready: true, checks: { database: "ok", migrations: "ok" } });
    await http().get("/health").expect(200); // older probes keep working
  });

  it("is never rate limited, even under a probe storm", async () => {
    const statuses = await Promise.all(Array.from({ length: 350 }, () => http().get("/health/live").then((r) => r.status)));
    expect(new Set(statuses)).toEqual(new Set([200]));
  });

  it("is not ready when this build ships a migration the database lacks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "migrations-"));
    for (const name of readdirSync(MIGRATIONS, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      mkdirSync(join(dir, name.name));
    }
    mkdirSync(join(dir, "29991231000000_future_change"));
    expect(await new HealthService(db, dir).readiness()).toEqual({
      ready: false,
      checks: { database: "ok", migrations: "pending" },
      pendingMigrations: ["29991231000000_future_change"],
    });
  });

  it("is not ready when the database is unreachable", async () => {
    const unreachable = createDb("postgresql://postgres@127.0.0.1:1/nowhere?connect_timeout=2");
    expect(await new HealthService(unreachable, MIGRATIONS).readiness()).toEqual({
      ready: false,
      checks: { database: "down", migrations: "unknown" },
    });
    await unreachable.$disconnect();
  });
});
