import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

/**
 * Sequential numbers per business ("order", "invoice:2026", …). Call inside the transaction
 * that uses the number: the counter row stays locked until commit, so numbers never collide,
 * and a rolled-back transaction gives its number back (no gaps, as invoices require).
 */
export class CounterRepository {
  constructor(private readonly db: Db | Tx) {}

  async next(businessId: string, name: string): Promise<number> {
    const rows = await this.db.$queryRaw<{ value: number }[]>`
      INSERT INTO business_counters (business_id, name, value) VALUES (${businessId}::uuid, ${name}, 1)
      ON CONFLICT (business_id, name) DO UPDATE SET value = business_counters.value + 1
      RETURNING value`;
    return rows[0]!.value;
  }
}
