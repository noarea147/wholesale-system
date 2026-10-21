import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import pg from "pg";

export const PASSWORD = "correct-horse-battery";

export interface Seed {
  apiUrl: string;
  databaseUrl: string;
  ownerEmail: string;
  businessId: string;
  shop: string;
  locations: { tunis: string; marsa: string };
}

export const seed: Seed = JSON.parse(readFileSync(join(import.meta.dirname, ".seed.json"), "utf8"));
export const db = new pg.Pool({ connectionString: seed.databaseUrl, max: 2 });

export function uniqueEmail(label: string): string {
  return `${label}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** The token in the newest email to `to` whose link contains `path`. */
export async function emailedToken(to: string, path: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { rows } = await db.query<{ text: string | null }>('SELECT text FROM outbox_emails WHERE "to" = $1 ORDER BY created_at DESC', [to]);
    for (const { text } of rows) {
      const match = text && new RegExp(`${path}[^\\s]*[?&]token=([A-Za-z0-9_-]+)`).exec(text);
      if (match) return match[1]!;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No email to ${to} with a ${path} link`);
}

export async function verifyEmailOf(email: string) {
  await db.query("UPDATE users SET email_verified_at = now() AT TIME ZONE 'UTC' WHERE email = $1", [email]);
}

export async function signIn(page: Page, email: string, password = PASSWORD, next = "/dashboard") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/?]/g, "\\$&")}$`));
}
