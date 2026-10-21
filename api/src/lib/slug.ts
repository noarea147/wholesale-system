import { generateToken } from "./crypto.js";
import { ConflictError } from "./errors.js";

export function slugify(text: string, fallback = "item"): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || fallback
  );
}

/** Returns `base`, or `base-xxxx` when taken. `exists` checks the relevant scope (global, per business…). */
export async function uniqueSlug(base: string, exists: (slug: string) => Promise<boolean>): Promise<string> {
  if (!(await exists(base))) return base;
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = generateToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
    const candidate = `${base}-${suffix}`;
    if (!(await exists(candidate))) return candidate;
  }
  throw new ConflictError("Could not generate a unique slug", "SLUG_UNAVAILABLE");
}
