import { test as base, expect } from "@playwright/test";

/** Every test fails if the page throws, logs an error, or the browser blocks something (CSP). */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        // A failed API call the test provoked on purpose shows up as a resource error: those are asserted in the UI.
        if (/Failed to load resource: the server responded with a status of 4\d\d/.test(text)) return;
        problems.push(`console: ${text}`);
      });
      await use(problems);
      expect(problems, "browser errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
