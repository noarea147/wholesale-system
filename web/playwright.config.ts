import { defineConfig, devices } from "@playwright/test";

export const WEB_URL = "http://localhost:3210";

/**
 * Browser tests against the real stack: e2e/global-setup.ts starts the API on a fresh database,
 * builds and starts this app, and seeds a shop. Locally Playwright drives the installed Chrome
 * (its own Chromium needs macOS 13+); CI uses Playwright's Chromium.
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...(process.env.CI ? {} : { channel: "chrome" }) } },
    { name: "phone", use: { ...devices["Pixel 7"], ...(process.env.CI ? {} : { channel: "chrome" }) }, grep: /@phone/ },
  ],
});
