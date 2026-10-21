import { Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export interface Vehicle {
  make: string;
  model: string;
  engine?: string;
  year?: number;
}

/** Only vehicles that something visible fits: an active variant of an active product. */
const VISIBLE = Prisma.sql`
  JOIN variants v ON v.id = f.variant_id AND v.status = 'ACTIVE'
  JOIN products p ON p.id = v.product_id AND p.status = 'ACTIVE'`;

export class FitmentRepository {
  constructor(private readonly db: Db | Tx) {}

  /** The import replaces the whole list (the spreadsheet is the source of truth). */
  async replaceAll(businessId: string, rows: { variantId: string; make: string; model: string; engine: string; yearFrom: number | null; yearTo: number | null; note: string }[]) {
    await this.db.fitment.deleteMany({ where: { businessId } });
    // createMany in chunks keeps each statement well under PostgreSQL's parameter limit.
    for (let i = 0; i < rows.length; i += 5_000) {
      await this.db.fitment.createMany({ data: rows.slice(i, i + 5_000).map((row) => ({ ...row, businessId })) });
    }
  }

  exportAll(businessId: string) {
    return this.db.fitment.findMany({
      where: { businessId },
      select: { make: true, model: true, engine: true, yearFrom: true, yearTo: true, note: true, variant: { select: { sku: true } } },
      orderBy: [{ make: "asc" }, { model: "asc" }, { engine: "asc" }, { yearFrom: "asc" }, { variant: { sku: "asc" } }, { id: "asc" }],
    });
  }

  async count(businessId: string): Promise<number> {
    return this.db.fitment.count({ where: { businessId } });
  }

  async makes(businessId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT f.make AS value FROM fitments f ${VISIBLE}
      WHERE f.business_id = ${businessId}::uuid ORDER BY 1`;
    return rows.map((row) => row.value);
  }

  async models(businessId: string, make: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT f.model AS value FROM fitments f ${VISIBLE}
      WHERE f.business_id = ${businessId}::uuid AND f.make = ${make} ORDER BY 1`;
    return rows.map((row) => row.value);
  }

  async engines(businessId: string, make: string, model: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT f.engine AS value FROM fitments f ${VISIBLE}
      WHERE f.business_id = ${businessId}::uuid AND f.make = ${make} AND f.model = ${model} AND f.engine <> '' ORDER BY 1`;
    return rows.map((row) => row.value);
  }

  /**
   * Variants that fit the vehicle, with the most specific note: a row for this engine wins
   * over a row for every engine. Rows without an engine fit all engines; open years fit all years.
   */
  async fitting(businessId: string, vehicle: Vehicle): Promise<Map<string, string>> {
    const rows = await this.db.$queryRaw<{ variantId: string; note: string }[]>`
      SELECT DISTINCT ON (f.variant_id) f.variant_id AS "variantId", f.note
      FROM fitments f
      WHERE f.business_id = ${businessId}::uuid AND f.make = ${vehicle.make} AND f.model = ${vehicle.model}
        ${vehicle.engine === undefined ? Prisma.empty : Prisma.sql`AND (f.engine = '' OR f.engine = ${vehicle.engine})`}
        ${vehicle.year === undefined ? Prisma.empty : Prisma.sql`AND (f.year_from IS NULL OR f.year_from <= ${vehicle.year}) AND (f.year_to IS NULL OR f.year_to >= ${vehicle.year})`}
      ORDER BY f.variant_id, (f.engine = '') ASC, (f.note = '') ASC`;
    return new Map(rows.map((row) => [row.variantId, row.note]));
  }
}
