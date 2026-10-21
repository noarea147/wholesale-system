import { parseDecimal } from "../../lib/money.js";
import { slugify } from "../../lib/slug.js";
import type { LegacyPointOfSale, LegacyProduct } from "./legacy-source.js";

/** Pure conversion rules from the old data model. Each is small and unit-tested. */

export function productSlug(product: LegacyProduct): string {
  return slugify(product.slug || product.title || String(product._id), "product");
}

/** subtitle, description and specification become one description. */
export function productDescription(product: LegacyProduct): string {
  const parts = [product.subtitle, product.description, product.specification ? `Specification:\n${product.specification}` : null]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.join("\n\n").slice(0, 10_000);
}

/** PUBLISHED → ACTIVE (only with a sellable variant), DELETED → ARCHIVED, anything else → DRAFT. */
export function productStatus(status: string | undefined, hasVariants: boolean): "ACTIVE" | "DRAFT" | "ARCHIVED" {
  if (status === "DELETED") return "ARCHIVED";
  if (status === "PUBLISHED" && hasVariants) return "ACTIVE";
  return "DRAFT";
}

/** "oil-5w30" + "5 L" → "OIL-5W30-5-L". Stable, so re-running the migration finds the same variant. */
export function variantSku(slug: string, volume: string): string {
  return `${slug}-${volume}`
    .toUpperCase()
    .replace(/[^A-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

/** Old prices were plain numbers in currency units (45, 45.5). Parsed from text, never via float maths. */
export function legacyPrice(price: number | string | undefined, currency: string): number | null {
  if (price === undefined || price === null || price === "") return null;
  return parseDecimal(String(price), currency);
}

/** "Shop Sousse Centre" → "SHOP-SOUSSE-CENTRE" (location codes: 2–32 chars). */
export function locationCode(name: string): string {
  const code = slugify(name, "location").toUpperCase().slice(0, 32).replace(/-+$/, "");
  return code.length >= 2 ? code : `LOC-${code}`;
}

/** GeoJSON [lng, lat] → coordinates, or null when missing or out of range. */
export function coordinates(location: LegacyPointOfSale["location"]): { latitude: number; longitude: number } | null {
  const [longitude, latitude] = location?.coordinates ?? [];
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) return null;
  return { latitude, longitude };
}

/** Old addresses were one free-text field; the city is taken as its last comma-separated part. */
export function splitAddress(address: string | undefined): { line: string; city: string } {
  const text = (address ?? "").trim();
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  return { line: text || "Unknown", city: parts.length > 1 ? parts.at(-1)! : "Unknown" };
}

/**
 * https://res.cloudinary.com/<cloud>/image/upload/[transformations/][v123/]<public_id>.<ext> → public_id,
 * or null when the URL is not an image of that Cloudinary account.
 */
export function cloudinaryPublicId(url: string | undefined, cloudName: string): string | null {
  if (!url) return null;
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
  const httpPrefix = prefix.replace("https://", "http://");
  if (!url.startsWith(prefix) && !url.startsWith(httpPrefix)) return null;
  const segments = url.slice(url.startsWith(prefix) ? prefix.length : httpPrefix.length).split("?")[0]!.split("/");
  while (segments.length > 1 && /^[a-z]{1,3}_[^/]*$/.test(segments[0]!)) segments.shift(); // transformations
  if (segments.length > 1 && /^v\d+$/.test(segments[0]!)) segments.shift(); // version
  const publicId = segments.join("/").replace(/\.[a-z0-9]{2,5}$/i, "");
  return publicId || null;
}

/** Old checkout-point IDs become referral codes when they fit the format (4–16 letters/digits). */
export function referralCode(uniqueId: string | undefined): string | null {
  const code = (uniqueId ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length >= 4 && code.length <= 16 ? code : null;
}

export function normalizeEmail(email: string | undefined): string | null {
  const value = (email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254 ? value : null;
}

export function normalizePhone(phone: string | undefined): string | null {
  const value = (phone ?? "").trim();
  return /^\+?[0-9 ()-]{6,20}$/.test(value) ? value : null;
}

export function isBcryptHash(hash: string | undefined): hash is string {
  return typeof hash === "string" && /^\$2[aby]\$\d{2}\$.{53}$/.test(hash);
}
