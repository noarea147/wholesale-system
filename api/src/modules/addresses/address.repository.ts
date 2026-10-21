import type { CustomerAddress, Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export class AddressRepository {
  constructor(private readonly db: Db | Tx) {}

  list(userId: string): Promise<CustomerAddress[]> {
    return this.db.customerAddress.findMany({ where: { userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  }

  count(userId: string): Promise<number> {
    return this.db.customerAddress.count({ where: { userId } });
  }

  find(userId: string, id: string): Promise<CustomerAddress | null> {
    return this.db.customerAddress.findFirst({ where: { id, userId } });
  }

  create(data: Prisma.CustomerAddressUncheckedCreateInput): Promise<CustomerAddress> {
    return this.db.customerAddress.create({ data });
  }

  update(id: string, data: Prisma.CustomerAddressUncheckedUpdateInput): Promise<CustomerAddress> {
    return this.db.customerAddress.update({ where: { id }, data });
  }

  async clearDefault(userId: string): Promise<void> {
    await this.db.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return (await this.db.customerAddress.deleteMany({ where: { id, userId } })).count === 1;
  }
}
