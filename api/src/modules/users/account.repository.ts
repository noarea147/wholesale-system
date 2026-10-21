import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

/** Account-wide data operations (deletion). Call inside a transaction. */
export class AccountRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Businesses where this user is the only owner: they must hand over ownership before leaving. */
  async soleOwnedBusinessNames(userId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ name: string }[]>`
      SELECT b.name FROM memberships m JOIN businesses b ON b.id = m.business_id
      WHERE m.user_id = ${userId}::uuid AND m.role = 'OWNER'
        AND (SELECT count(*) FROM memberships o WHERE o.business_id = m.business_id AND o.role = 'OWNER') = 1
      ORDER BY b.name`;
    return rows.map((row) => row.name);
  }

  /**
   * Erases personal data and keeps an anonymous husk, so orders and audit entries that point
   * at this user stay valid. Orders keep the contact snapshot taken at checkout (accounting record).
   */
  async erase(userId: string, unusablePasswordHash: string): Promise<void> {
    await this.db.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.invalid`,
        fullName: "Deleted user",
        phone: null,
        passwordHash: unusablePasswordHash,
        emailVerifiedAt: null,
        platformRole: "USER",
        status: "DELETED",
      },
    });
    await this.db.session.deleteMany({ where: { userId } });
    await this.db.oneTimeToken.deleteMany({ where: { userId } });
    await this.db.membership.deleteMany({ where: { userId } });
    await this.db.businessCustomer.deleteMany({ where: { userId } });
    await this.db.notification.deleteMany({ where: { userId } });
    await this.db.pushDevice.deleteMany({ where: { userId } });
    await this.db.customerAddress.deleteMany({ where: { userId } });
    // Their orders stay with the shops (stock, totals, accounting) but no longer say who or where:
    // name, phone, email, note and street go; the map point is blurred to about a kilometre.
    await this.db.$executeRaw`
      UPDATE orders SET contact_name = 'Deleted customer', contact_phone = '-', contact_email = NULL, customer_note = '',
        delivery_address = CASE WHEN delivery_address IS NULL THEN NULL ELSE '-' END,
        delivery_latitude = round(delivery_latitude::numeric, 2)::double precision,
        delivery_longitude = round(delivery_longitude::numeric, 2)::double precision
      WHERE customer_user_id = ${userId}::uuid`;
  }
}
