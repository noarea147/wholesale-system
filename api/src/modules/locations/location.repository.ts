import { Prisma, type Location, type LocationStatus, type LocationType, type User } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export interface LocationData {
  type: LocationType;
  name: string;
  code: string;
  phone: string | null;
  addressLine: string;
  city: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  sellsOnline: boolean;
  deliveryRadiusKm: number | null;
  openingHours: Prisma.InputJsonObject | null;
  status: LocationStatus;
}

export type LocationMemberUser = Pick<User, "id" | "email" | "fullName">;

export class LocationRepository {
  constructor(private readonly db: Db | Tx) {}

  /** All locations, or only `ids` when given (staff scope). */
  list(businessId: string, ids: string[] | null): Promise<Location[]> {
    return this.db.location.findMany({
      where: { businessId, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
  }

  findById(businessId: string, id: string): Promise<Location | null> {
    return this.db.location.findUnique({ where: { businessId_id: { businessId, id } } });
  }

  findByCode(businessId: string, code: string): Promise<Location | null> {
    return this.db.location.findUnique({ where: { businessId_code: { businessId, code } } });
  }

  async codeExists(businessId: string, code: string, exceptId?: string): Promise<boolean> {
    const count = await this.db.location.count({ where: { businessId, code, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
    return count > 0;
  }

  create(businessId: string, data: LocationData): Promise<Location> {
    return this.db.location.create({ data: { businessId, ...data, openingHours: json(data.openingHours) } });
  }

  update(businessId: string, id: string, data: Partial<LocationData>): Promise<Location> {
    const { openingHours, ...rest } = data;
    return this.db.location.update({
      where: { businessId_id: { businessId, id } },
      data: { ...rest, ...(openingHours === undefined ? {} : { openingHours: json(openingHours) }) },
    });
  }

  async assignedLocationIds(businessId: string, userId: string): Promise<string[]> {
    const rows = await this.db.locationMember.findMany({ where: { businessId, userId }, select: { locationId: true } });
    return rows.map((row) => row.locationId);
  }

  async members(businessId: string, locationId: string): Promise<LocationMemberUser[]> {
    const rows = await this.db.locationMember.findMany({
      where: { businessId, locationId },
      select: { membership: { select: { user: { select: { id: true, email: true, fullName: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => row.membership.user);
  }

  async countMemberships(businessId: string, userIds: string[]): Promise<number> {
    return this.db.membership.count({ where: { businessId, userId: { in: userIds } } });
  }

  /** Replaces the staff assigned to a location. Call inside a transaction. */
  async replaceMembers(businessId: string, locationId: string, userIds: string[]): Promise<void> {
    await this.db.locationMember.deleteMany({ where: { businessId, locationId } });
    await this.db.locationMember.createMany({ data: userIds.map((userId) => ({ businessId, locationId, userId })) });
  }
}

/** Prisma needs an explicit DbNull to store SQL NULL in a JSON column. */
function json(value: Prisma.InputJsonObject | null | undefined) {
  return value === null || value === undefined ? Prisma.DbNull : value;
}
