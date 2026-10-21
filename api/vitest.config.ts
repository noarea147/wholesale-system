import { existsSync } from "node:fs";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Local overrides in .env.test (git-ignored); CI and fresh clones use the committed template.
config({ path: existsSync(".env.test") ? ".env.test" : ".env.test.example", override: true });
// `TEST_LOG_LEVEL=error npm test` shows server-side errors while debugging a failing test.
if (process.env.TEST_LOG_LEVEL) process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL;

export default defineConfig({
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    // One shared test database: run files one after another.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
