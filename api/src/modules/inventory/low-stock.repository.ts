import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export interface LowStockItem {
  businessId: string;
  locationId: string;
  locationName: string;
  variantId: string;
  productName: string;
  variantName: string;
  available: number;
}

export class LowStockRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Items at or below their reorder level with no open alert yet. */
  newlyLow(limit: number): Promise<LowStockItem[]> {
    return this.db.$queryRaw<LowStockItem[]>`
      SELECT s.business_id AS "businessId", s.location_id AS "locationId", l.name AS "locationName", v.id AS "variantId",
             p.name AS "productName", v.name AS "variantName", (s.on_hand - s.reserved) AS available
      FROM stock_levels s
      JOIN variants v ON v.id = s.variant_id JOIN products p ON p.id = v.product_id JOIN locations l ON l.id = s.location_id
      WHERE v.reorder_level IS NOT NULL AND v.status = 'ACTIVE' AND p.status <> 'ARCHIVED' AND l.status = 'ACTIVE'
        AND (s.on_hand - s.reserved) <= v.reorder_level
        AND NOT EXISTS (SELECT 1 FROM low_stock_alerts a WHERE a.location_id = s.location_id AND a.variant_id = s.variant_id AND a.resolved_at IS NULL)
      LIMIT ${limit}`;
  }

  /** Opens the alert; false if another worker just did (one open alert per item and location). */
  async open(item: LowStockItem): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO low_stock_alerts (id, business_id, location_id, variant_id)
      VALUES (gen_random_uuid(), ${item.businessId}::uuid, ${item.locationId}::uuid, ${item.variantId}::uuid)
      ON CONFLICT (location_id, variant_id) WHERE resolved_at IS NULL DO NOTHING
      RETURNING id`;
    return rows.length === 1;
  }

  /** Closes alerts whose item is back above its level (or no longer watched), so it can alert again later. */
  async resolveRecovered(): Promise<number> {
    return this.db.$executeRaw`
      UPDATE low_stock_alerts a SET resolved_at = now() AT TIME ZONE 'UTC'
      FROM stock_levels s JOIN variants v ON v.id = s.variant_id
      WHERE a.resolved_at IS NULL AND s.location_id = a.location_id AND s.variant_id = a.variant_id
        AND (v.reorder_level IS NULL OR (s.on_hand - s.reserved) > v.reorder_level)`;
  }
}
