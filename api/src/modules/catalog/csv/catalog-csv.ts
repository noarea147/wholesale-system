import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { formatDecimal, parseDecimal } from "../../../lib/money.js";
import { safeCell, unsafeCell } from "../../../lib/spreadsheet-cells.js";

/**
 * The catalog spreadsheet format: one row per variant, product columns repeated.
 * Pure (no database): parsing, validation and writing live here; applying lives in the service.
 */
export const CATALOG_COLUMNS = [
  "product_slug",
  "product_name",
  "description",
  "category_slug",
  "product_status",
  "vat_rate",
  "sku",
  "variant_name",
  "options",
  "price",
  "compare_at_price",
  "min_order_quantity",
  "variant_status",
] as const;

export const MAX_IMPORT_ROWS = 5000;

export interface CsvRowError {
  row: number; // spreadsheet row number (header = 1)
  column?: string;
  message: string;
}

export interface ParsedVariant {
  row: number;
  sku: string;
  name: string;
  options: Record<string, string>;
  price: number;
  compareAtPrice: number | null;
  minOrderQuantity: number;
  status: "ACTIVE" | "ARCHIVED";
}

export interface ParsedProduct {
  row: number;
  slug: string;
  name: string;
  description: string;
  categorySlug: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED" | null; // null = keep existing (DRAFT if new)
  vatRateBps: number | null;
  variants: ParsedVariant[];
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;
function parseVatPercent(text: string): number | null | undefined {
  if (text === "") return null;
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
  return bps <= 10_000 ? bps : undefined;
}

function parseOptions(text: string): Record<string, string> | undefined {
  if (text === "") return {};
  const options: Record<string, string> = {};
  for (const pair of text.split(";")) {
    const [key, value, extra] = pair.split("=").map((part) => part.trim());
    if (!key || !value || extra !== undefined || key.length > 40 || value.length > 80) return undefined;
    options[key] = value;
  }
  return Object.keys(options).length <= 5 ? options : undefined;
}

/**
 * Parses and validates the whole file. Returns every problem found (up to 100), so a user fixes
 * a spreadsheet in one pass instead of one error at a time.
 */
export function parseCatalogCsv(text: string, currency: string): { products: ParsedProduct[]; errors: CsvRowError[] } {
  const errors: CsvRowError[] = [];
  let records: string[][];
  try {
    records = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: false, trim: true });
  } catch (error) {
    return { products: [], errors: [{ row: 0, message: `Not a valid CSV file: ${(error as Error).message}` }] };
  }

  const header = records[0]?.map((cell) => cell.toLowerCase());
  const missing = CATALOG_COLUMNS.filter((column) => !header?.includes(column));
  if (!header || missing.length > 0) {
    return { products: [], errors: [{ row: 1, message: `Missing columns: ${missing.join(", ") || "header row"}` }] };
  }
  if (records.length - 1 > MAX_IMPORT_ROWS) {
    return { products: [], errors: [{ row: 0, message: `At most ${MAX_IMPORT_ROWS} rows per import` }] };
  }

  const at = (record: string[], column: (typeof CATALOG_COLUMNS)[number]) => unsafeCell(record[header.indexOf(column)] ?? "");
  const products = new Map<string, ParsedProduct>();
  const seenSkus = new Map<string, number>();

  records.slice(1).forEach((record, index) => {
    const row = index + 2;
    const fail = (column: string, message: string) => errors.push({ row, column, message });

    const slug = at(record, "product_slug").toLowerCase();
    if (!SLUG.test(slug)) fail("product_slug", "Use lowercase letters, numbers and single dashes");
    const name = at(record, "product_name");
    if (!name || name.length > 200) fail("product_name", "Required, at most 200 characters");
    const description = at(record, "description");
    if (description.length > 10_000) fail("description", "At most 10000 characters");
    const categorySlug = at(record, "category_slug").toLowerCase() || null;
    if (categorySlug && !SLUG.test(categorySlug)) fail("category_slug", "Not a valid slug");
    const statusText = at(record, "product_status").toUpperCase();
    if (statusText && !["DRAFT", "ACTIVE", "ARCHIVED"].includes(statusText)) fail("product_status", "DRAFT, ACTIVE or ARCHIVED");
    const vatRateBps = parseVatPercent(at(record, "vat_rate"));
    if (vatRateBps === undefined) fail("vat_rate", "A percentage such as 19 or 7 (blank = shop default)");

    const sku = at(record, "sku").toUpperCase();
    if (!SKU.test(sku)) fail("sku", "Letters, numbers, dot, dash or underscore");
    else if (seenSkus.has(sku)) fail("sku", `Also used on row ${seenSkus.get(sku)}`);
    else seenSkus.set(sku, row);
    const variantName = at(record, "variant_name");
    if (!variantName || variantName.length > 120) fail("variant_name", "Required, at most 120 characters");
    const options = parseOptions(at(record, "options"));
    if (!options) fail("options", 'Up to 5 pairs like "volume=5 L;grade=5W-30"');
    const price = parseDecimal(at(record, "price"), currency);
    if (price === null) fail("price", `An amount such as ${formatDecimal(45_000, currency)}`);
    const compareText = at(record, "compare_at_price");
    const compareAtPrice = compareText ? parseDecimal(compareText, currency) : null;
    if (compareText && compareAtPrice === null) fail("compare_at_price", "Not a valid amount");
    if (price !== null && compareAtPrice !== null && compareAtPrice <= price) fail("compare_at_price", "Must be greater than price");
    const minText = at(record, "min_order_quantity") || "1";
    const minOrderQuantity = /^\d{1,5}$/.test(minText) && Number(minText) >= 1 ? Number(minText) : null;
    if (minOrderQuantity === null) fail("min_order_quantity", "A whole number from 1");
    const variantStatus = (at(record, "variant_status").toUpperCase() || "ACTIVE") as ParsedVariant["status"];
    if (!["ACTIVE", "ARCHIVED"].includes(variantStatus)) fail("variant_status", "ACTIVE or ARCHIVED");

    const variant: ParsedVariant = {
      row,
      sku,
      name: variantName,
      options: options ?? {},
      price: price ?? 0,
      compareAtPrice,
      minOrderQuantity: minOrderQuantity ?? 1,
      status: variantStatus,
    };

    const existing = products.get(slug);
    if (!existing) {
      products.set(slug, {
        row,
        slug,
        name,
        description,
        categorySlug,
        status: (statusText || null) as ParsedProduct["status"],
        vatRateBps: vatRateBps ?? null,
        variants: [variant],
      });
      return;
    }
    // Product columns repeat on every variant row; they must agree.
    const conflicts: [string, unknown, unknown][] = [
      ["product_name", existing.name, name],
      ["description", existing.description, description],
      ["category_slug", existing.categorySlug, categorySlug],
      ["product_status", existing.status, statusText || null],
      ["vat_rate", existing.vatRateBps, vatRateBps ?? null],
    ];
    for (const [column, first, here] of conflicts) {
      if (first !== here) fail(column, `Differs from row ${existing.row} for product "${slug}"`);
    }
    existing.variants.push(variant);
  });

  return { products: [...products.values()], errors: errors.slice(0, 100) };
}

export interface ExportProduct {
  slug: string;
  name: string;
  description: string;
  categorySlug: string | null;
  status: string;
  vatRateBps: number | null;
  variants: {
    sku: string;
    name: string;
    options: Record<string, string>;
    price: number;
    compareAtPrice: number | null;
    minOrderQuantity: number;
    status: string;
  }[];
}

/** UTF-8 with BOM so spreadsheet apps show accents correctly. */
export function writeCatalogCsv(products: ExportProduct[], currency: string): string {
  const rows = products.flatMap((product) =>
    product.variants.map((variant) =>
      [
        product.slug,
        product.name,
        product.description,
        product.categorySlug ?? "",
        product.status,
        product.vatRateBps === null ? "" : String(product.vatRateBps / 100),
        variant.sku,
        variant.name,
        Object.entries(variant.options)
          .map(([key, value]) => `${key}=${value}`)
          .join(";"),
        formatDecimal(variant.price, currency),
        variant.compareAtPrice === null ? "" : formatDecimal(variant.compareAtPrice, currency),
        String(variant.minOrderQuantity),
        variant.status,
      ].map(safeCell),
    ),
  );
  return "﻿" + stringify([[...CATALOG_COLUMNS], ...rows]);
}
