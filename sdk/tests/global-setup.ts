import { execSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import pg from "pg";
import type { TestProject } from "vitest/node";

/**
 * Starts the real API (as its own process) on a dedicated, freshly created database. The SDK talks
 * to it over HTTP like any app would. At the end, the API's own metrics tell which routes were
 * called: every route in the contract must have been exercised through the SDK.
 */

const API = join(import.meta.dirname, "../../api");
const METRICS_TOKEN = "sdk-tests-metrics-token-at-least-32-characters";

declare module "vitest" {
  export interface ProvidedContext {
    apiUrl: string;
    databaseUrl: string;
  }
}

/** The API's test settings (.env.test, or the committed template). */
function apiTestEnv(): Record<string, string> {
  const file = existsSync(join(API, ".env.test")) ? ".env.test" : ".env.test.example";
  const env: Record<string, string> = {};
  for (const line of readFileSync(join(API, file), "utf8").split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]!] = match[2]!.replace(/^"(.*)"$/, "$1");
  }
  return env;
}

async function recreateDatabase(url: URL) {
  const name = url.pathname.slice(1);
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, "listening");
  const { port } = server.address() as { port: number };
  server.close();
  return port;
}

async function waitUntilReady(url: string, exited: () => boolean) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (exited()) throw new Error("The API process exited during start-up (see its output above)");
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The API did not become ready in 30 s");
}

/** "METHOD /route/pattern" of every route the API answered during the run. */
async function routesCalled(apiUrl: string): Promise<Set<string>> {
  const text = await (await fetch(`${apiUrl}/metrics`, { headers: { Authorization: `Bearer ${METRICS_TOKEN}` } })).text();
  const called = new Set<string>();
  for (const [, method, route] of text.matchAll(/^http_requests_total\{method="(\w+)",route="([^"]+)"/gm)) {
    called.add(`${method} ${route}`);
  }
  return called;
}

function contractRoutes(): string[] {
  const source = readFileSync(join(import.meta.dirname, "../src/contracts.ts"), "utf8");
  const table = source.slice(source.indexOf("export type Endpoints = {"));
  return [...table.matchAll(/^ {2}"((?:GET|POST|PUT|PATCH|DELETE) [^"]+)": /gm)].map((m) => m[1]!);
}

export default async function setup(project: TestProject) {
  const env = apiTestEnv();
  const databaseUrl = new URL(env.DATABASE_URL!);
  databaseUrl.pathname = "/commerce_sdk_test";
  await recreateDatabase(databaseUrl);
  execSync("npx prisma migrate deploy", { cwd: API, env: { ...process.env, DATABASE_URL: databaseUrl.toString() }, stdio: "ignore" });

  const port = await freePort();
  const apiUrl = `http://127.0.0.1:${port}`;
  const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: API,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      ...env,
      DATABASE_URL: databaseUrl.toString(),
      PORT: String(port),
      LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "silent",
      METRICS_TOKEN,
      // An SMTP server that refuses connections: emails stay in the outbox, where tests read their links.
      MAIL_DRIVER: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "9",
      SMTP_USER: "test",
      SMTP_PASSWORD: "test",
    },
  });
  let exited = false;
  api.on("exit", () => (exited = true));
  await waitUntilReady(`${apiUrl}/health/ready`, () => exited);

  project.provide("apiUrl", apiUrl);
  project.provide("databaseUrl", databaseUrl.toString());

  return async () => {
    try {
      // Only meaningful when the whole suite ran (not a single file or a filtered test).
      if (!process.env.SDK_SKIP_ROUTE_COVERAGE) {
        const called = await routesCalled(apiUrl);
        const missed = contractRoutes().filter((route) => !called.has(route));
        if (missed.length > 0) {
          throw new Error(`Routes never called through the SDK in this run:\n  ${missed.join("\n  ")}`);
        }
      }
    } finally {
      api.kill("SIGTERM");
      if (!exited) await once(api, "exit");
    }
  };
}
