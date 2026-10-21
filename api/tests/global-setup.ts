import { execSync } from "node:child_process";

/** Brings the test database schema up to date once per run. */
export default function setup() {
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: process.env });
}
