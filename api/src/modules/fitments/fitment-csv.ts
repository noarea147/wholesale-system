import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { safeCell, unsafeCell } from "../../lib/spreadsheet-cells.js";
import type { CsvRowError } from "../catalog/csv/catalog-csv.js";

/**
 * The fitment spreadsheet: one row per "this SKU fits this vehicle".
 * Pure (no database): parsing, validation and writing live here; applying lives in the service.
 */
export const FITMENT_COLUMNS = ["make", "model", "engine", "year_from", "year_to", "sku", "note"] as const;

export const MAX_FITMENT_ROWS = 20_000;

export interface FitmentRow {
  row: number;
  make: string;
  model: string;
  engine: string;
  yearFrom: number | null;
  yearTo: number | null;
  sku: string;
  note: string;
}

const SKU = /^[A-Z0-9][A-Z0-9._-]{0,63}$/;

/** One line, single spaces: "Peugeot  208 " and "Peugeot 208" are the same vehicle. */
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

function parseYear(text: string): number | null | undefined {
  if (text === "") return null;
  return /^\d{4}$/.test(text) && Number(text) >= 1900 && Number(text) <= 2100 ? Number(text) : undefined;
}

/** Parses and validates the whole file, returning every problem found (up to 100). */
export function parseFitmentCsv(text: string): { rows: FitmentRow[]; errors: CsvRowError[] } {
  const errors: CsvRowError[] = [];
  let records: string[][];
  try {
    records = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: false, trim: true });
  } catch (error) {
    return { rows: [], errors: [{ row: 0, message: `Not a valid CSV file: ${(error as Error).message}` }] };
  }

  const header = records[0]?.map((cell) => cell.toLowerCase());
  const missing = FITMENT_COLUMNS.filter((column) => !header?.includes(column));
  if (!header || missing.length > 0) {
    return { rows: [], errors: [{ row: 1, message: `Missing columns: ${missing.join(", ") || "header row"}` }] };
  }
  if (records.length - 1 > MAX_FITMENT_ROWS) {
    return { rows: [], errors: [{ row: 0, message: `At most ${MAX_FITMENT_ROWS} rows per import` }] };
  }

  const at = (record: string[], column: (typeof FITMENT_COLUMNS)[number]) => tidy(unsafeCell(record[header.indexOf(column)] ?? ""));
  const seen = new Map<string, number>();
  const rows: FitmentRow[] = [];

  records.slice(1).forEach((record, index) => {
    const row = index + 2;
    const fail = (column: string, message: string) => errors.push({ row, column, message });

    const make = at(record, "make");
    if (!make || make.length > 80) fail("make", "Required, at most 80 characters");
    const model = at(record, "model");
    if (!model || model.length > 80) fail("model", "Required, at most 80 characters");
    const engine = at(record, "engine");
    if (engine.length > 80) fail("engine", "At most 80 characters (blank: every engine)");
    const yearFrom = parseYear(at(record, "year_from"));
    if (yearFrom === undefined) fail("year_from", "A year such as 2015, or blank");
    const yearTo = parseYear(at(record, "year_to"));
    if (yearTo === undefined) fail("year_to", "A year such as 2020, or blank");
    if (yearFrom && yearTo && yearFrom > yearTo) fail("year_to", "Must not be before year_from");
    const sku = at(record, "sku").toUpperCase();
    if (!SKU.test(sku)) fail("sku", "Letters, numbers, dot, dash or underscore");
    const note = at(record, "note");
    if (note.length > 200) fail("note", "At most 200 characters");

    const key = [make, model, engine, yearFrom, yearTo, sku].join("\u0000").toLowerCase();
    if (seen.has(key)) fail("sku", `Same as row ${seen.get(key)}`);
    else seen.set(key, row);

    rows.push({ row, make, model, engine, yearFrom: yearFrom ?? null, yearTo: yearTo ?? null, sku, note });
  });

  return { rows, errors: errors.slice(0, 100) };
}

/** UTF-8 with BOM so spreadsheet apps show accents correctly. */
export function writeFitmentCsv(rows: Omit<FitmentRow, "row">[]): string {
  const cells = rows.map((r) =>
    [r.make, r.model, r.engine, r.yearFrom?.toString() ?? "", r.yearTo?.toString() ?? "", r.sku, r.note].map(safeCell),
  );
  return "﻿" + stringify([[...FITMENT_COLUMNS], ...cells]);
}
