/**
 * Grants or revokes platform-admin rights. There is deliberately no API for this:
 * it requires shell access to the server.
 *
 *   npm run admin:grant -- someone@example.com
 *   npm run admin:grant -- someone@example.com --revoke
 */
import { loadEnv } from "../config/env.js";
import { createDb } from "../lib/db.js";
import { AuditRepository } from "../modules/audit/audit.repository.js";

const [email, flag] = process.argv.slice(2);
if (!email || (flag && flag !== "--revoke")) {
  console.error("Usage: npm run admin:grant -- <email> [--revoke]");
  process.exit(1);
}

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const role = flag === "--revoke" ? "USER" : "ADMIN";

try {
  await db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || user.status !== "ACTIVE") throw new Error(`No active user with email ${email}`);
    await tx.user.update({ where: { id: user.id }, data: { platformRole: role } });
    await new AuditRepository(tx).record({
      actorUserId: null,
      action: role === "ADMIN" ? "admin.granted_via_cli" : "admin.revoked_via_cli",
      targetType: "user",
      targetId: user.id,
    });
  });
  console.log(`${email} is now ${role === "ADMIN" ? "a platform admin" : "a regular user"}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
