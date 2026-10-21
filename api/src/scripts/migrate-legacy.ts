/**
 * Copies the old Gazprom MongoDB data into a business of the new platform.
 *
 *   npm run migrate:legacy -- --mongo-url mongodb://… --mongo-db gazprom --business gazprom-tunisie --dry-run
 *   npm run migrate:legacy -- --mongo-url mongodb://… --mongo-db gazprom --business gazprom-tunisie
 *
 * Options: --cloud <cloudinary cloud name> (default: CLOUDINARY_CLOUD_NAME), --country TN (default TN).
 * Always run with --dry-run first and read the report. The old database is only read.
 */
import { parseArgs } from "node:util";
import { loadEnv } from "../config/env.js";
import { bindRepositories } from "../container.js";
import { createDb } from "../lib/db.js";
import { createTransactionRunner } from "../lib/transaction.js";
import { LegacyMigrator } from "../modules/legacy/legacy-migrator.js";
import { MongoLegacySource } from "../modules/legacy/mongo-legacy-source.js";
import { createMediaRegistry } from "../modules/media/storage/media-registry.js";

const { values } = parseArgs({
  options: {
    "mongo-url": { type: "string" },
    "mongo-db": { type: "string" },
    business: { type: "string" },
    cloud: { type: "string" },
    country: { type: "string", default: "TN" },
    "dry-run": { type: "boolean", default: false },
  },
});

if (!values["mongo-url"] || !values["mongo-db"] || !values.business) {
  console.error("Usage: npm run migrate:legacy -- --mongo-url <url> --mongo-db <name> --business <slug> [--dry-run] [--cloud <name>] [--country TN]");
  process.exit(1);
}

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const source = await MongoLegacySource.connect(values["mongo-url"], values["mongo-db"]);

try {
  const migrator = new LegacyMigrator(
    source,
    createTransactionRunner(db, bindRepositories, { timeoutMs: 30 * 60_000 }),
    createMediaRegistry(env),
  );
  const report = await migrator.run({
    businessSlug: values.business,
    dryRun: values["dry-run"],
    cloudinaryCloudName: values.cloud ?? env.CLOUDINARY_CLOUD_NAME,
    country: values.country.toUpperCase(),
  });
  console.log(JSON.stringify(report, null, 2));
  console.log(report.dryRun ? "\nDRY RUN — nothing was written. Re-run without --dry-run to apply." : "\nMigration applied.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await source.close();
  await db.$disconnect();
}
