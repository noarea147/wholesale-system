import { Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";

/**
 * Read-only figures for a business. Sales are counted from invoices (issued when an order is
 * completed) and refunds from credit notes, so the report always agrees with the legal documents.
 * Days are the business's own (its time zone), not the server's.
 */
const localDay = (column: Prisma.Sql, tz: string) => Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date`;

export interface Period {
  from: string; // YYYY-MM-DD, local, inclusive
  to: string; // YYYY-MM-DD, local, inclusive
  locationIds?: string[];
}

export class ReportRepository {
  constructor(private readonly db: Db) {}

  private atLocations(column: Prisma.Sql, ids?: string[]) {
    return ids ? Prisma.sql`AND ${column} = ANY(${ids}::uuid[])` : Prisma.empty;
  }

  async sales(businessId: string, tz: string, period: Period) {
    const inPeriod = (column: Prisma.Sql) => Prisma.sql`${localDay(column, tz)} BETWEEN ${period.from}::date AND ${period.to}::date`;
    const [totals] = await this.db.$queryRaw<{ orders: number; sales: bigint; discounts: bigint; refunds: bigint; refundCount: number }[]>`
      SELECT
        (SELECT count(*)::int FROM invoices i JOIN orders o ON o.id = i.order_id
          WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}) AS orders,
        (SELECT coalesce(sum((i.totals->>'totalInclVat')::bigint), 0) FROM invoices i JOIN orders o ON o.id = i.order_id
          WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}) AS sales,
        (SELECT coalesce(sum(o.discount), 0) FROM invoices i JOIN orders o ON o.id = i.order_id
          WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}) AS discounts,
        (SELECT coalesce(sum((c.totals->>'totalInclVat')::bigint), 0) FROM credit_notes c JOIN orders o ON o.id = c.order_id
          WHERE c.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`c.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}) AS refunds,
        (SELECT count(*)::int FROM credit_notes c JOIN orders o ON o.id = c.order_id
          WHERE c.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`c.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}) AS "refundCount"`;

    const byDay = await this.db.$queryRaw<{ day: string; orders: number; sales: bigint; refunds: bigint }[]>`
      WITH days AS (SELECT generate_series(${period.from}::date, ${period.to}::date, interval '1 day')::date AS day),
      sold AS (
        SELECT ${localDay(Prisma.sql`i.issued_at`, tz)} AS day, count(*)::int AS orders, sum((i.totals->>'totalInclVat')::bigint) AS sales
        FROM invoices i JOIN orders o ON o.id = i.order_id
        WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}
        GROUP BY 1),
      refunded AS (
        SELECT ${localDay(Prisma.sql`c.issued_at`, tz)} AS day, sum((c.totals->>'totalInclVat')::bigint) AS refunds
        FROM credit_notes c JOIN orders o ON o.id = c.order_id
        WHERE c.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`c.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}
        GROUP BY 1)
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(s.orders, 0) AS orders, coalesce(s.sales, 0) AS sales, coalesce(r.refunds, 0) AS refunds
      FROM days d LEFT JOIN sold s ON s.day = d.day LEFT JOIN refunded r ON r.day = d.day
      ORDER BY d.day`;

    const byLocation = await this.db.$queryRaw<{ locationId: string; name: string; orders: number; sales: bigint }[]>`
      SELECT l.id AS "locationId", l.name, count(*)::int AS orders, sum((i.totals->>'totalInclVat')::bigint) AS sales
      FROM invoices i JOIN orders o ON o.id = i.order_id JOIN locations l ON l.id = o.location_id
      WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}
      GROUP BY l.id, l.name ORDER BY sales DESC`;

    const topProducts = await this.db.$queryRaw<{ sku: string; description: string; quantity: number; sales: bigint }[]>`
      SELECT line->>'sku' AS sku, min(line->>'description') AS description,
             sum((line->>'quantity')::int)::int AS quantity, sum((line->>'totalInclVat')::bigint) AS sales
      FROM invoices i JOIN orders o ON o.id = i.order_id, jsonb_array_elements(i.lines) AS line
      WHERE i.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`i.issued_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}
        AND line->>'sku' <> 'DELIVERY'
      GROUP BY 1 ORDER BY sales DESC LIMIT 10`;

    // What happened to the orders placed in the period (completion, cancellation rates).
    const outcomes = await this.db.$queryRaw<{ status: string; count: number }[]>`
      SELECT status::text, count(*)::int FROM orders o
      WHERE o.business_id = ${businessId}::uuid AND ${inPeriod(Prisma.sql`o.created_at`)} ${this.atLocations(Prisma.sql`o.location_id`, period.locationIds)}
      GROUP BY status`;

    return { totals: totals!, byDay, byLocation, topProducts, outcomes };
  }

  /** Items at or below their reorder level, per location. */
  lowStock(businessId: string, locationIds?: string[]) {
    return this.db.$queryRaw<
      { locationId: string; locationName: string; variantId: string; sku: string; variantName: string; productName: string; available: number; reorderLevel: number }[]
    >`
      SELECT l.id AS "locationId", l.name AS "locationName", v.id AS "variantId", v.sku, v.name AS "variantName", p.name AS "productName",
             (s.on_hand - s.reserved) AS available, v.reorder_level AS "reorderLevel"
      FROM stock_levels s
      JOIN variants v ON v.id = s.variant_id JOIN products p ON p.id = v.product_id JOIN locations l ON l.id = s.location_id
      WHERE s.business_id = ${businessId}::uuid AND v.reorder_level IS NOT NULL AND v.status = 'ACTIVE' AND p.status <> 'ARCHIVED'
        AND l.status = 'ACTIVE' AND (s.on_hand - s.reserved) <= v.reorder_level ${this.atLocations(Prisma.sql`l.id`, locationIds)}
      ORDER BY (s.on_hand - s.reserved) - v.reorder_level, p.name`;
  }

  timezone(businessId: string) {
    return this.db.business.findUniqueOrThrow({ where: { id: businessId }, select: { timezone: true, currency: true } });
  }
}
