import type { Location } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { LocationRepository } from "./location.repository.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import { toLocationDto, type LocationDto } from "./location.dto.js";
import type { CreateLocationInput, UpdateLocationInput } from "./location.schemas.js";

/**
 * Locations and who may work at them.
 * Owners and managers reach every location; STAFF only the locations they are assigned to.
 * Other modules call `assertAccess` / `accessibleIds` instead of re-implementing that rule.
 */
export class LocationService {
  constructor(
    private readonly locations: LocationRepository,
    private readonly transaction: TransactionRunner<{ locations: LocationRepository; audit: AuditRepository }>,
  ) {}

  /** null means "all locations". */
  async accessibleIds(tenant: MembershipContext): Promise<string[] | null> {
    if (tenant.role !== "STAFF") return null;
    return this.locations.assignedLocationIds(tenant.businessId, tenant.userId);
  }

  /** Returns the location, or 404 when it does not exist or the caller may not see it. */
  async assertAccess(tenant: MembershipContext, locationId: string): Promise<Location> {
    const location = await this.locations.findById(tenant.businessId, locationId);
    const allowed = await this.accessibleIds(tenant);
    if (!location || (allowed && !allowed.includes(locationId))) throw new NotFoundError("Location");
    return location;
  }

  async list(tenant: MembershipContext): Promise<LocationDto[]> {
    const ids = await this.accessibleIds(tenant);
    return (await this.locations.list(tenant.businessId, ids)).map(toLocationDto);
  }

  async get(tenant: MembershipContext, locationId: string): Promise<LocationDto> {
    return toLocationDto(await this.assertAccess(tenant, locationId));
  }

  async create(businessId: string, input: CreateLocationInput): Promise<LocationDto> {
    const coordinates = { latitude: input.latitude ?? null, longitude: input.longitude ?? null };
    this.assertCoordinates(input.type, coordinates.latitude, coordinates.longitude);
    await this.assertCodeFree(businessId, input.code);

    const location = await this.locations.create(businessId, {
      type: input.type,
      name: input.name,
      code: input.code,
      phone: input.phone ?? null,
      addressLine: input.addressLine,
      city: input.city,
      country: input.country,
      ...coordinates,
      sellsOnline: input.sellsOnline ?? true,
      deliveryRadiusKm: input.deliveryRadiusKm ?? null,
      openingHours: input.openingHours ?? null,
      status: "ACTIVE",
    });
    return toLocationDto(location);
  }

  async update(businessId: string, locationId: string, input: UpdateLocationInput): Promise<LocationDto> {
    const current = await this.locations.findById(businessId, locationId);
    if (!current) throw new NotFoundError("Location");

    this.assertCoordinates(
      current.type,
      input.latitude === undefined ? current.latitude : input.latitude,
      input.longitude === undefined ? current.longitude : input.longitude,
    );
    if (input.code && input.code !== current.code) await this.assertCodeFree(businessId, input.code, locationId);

    return toLocationDto(await this.locations.update(businessId, locationId, input));
  }

  async listMembers(businessId: string, locationId: string) {
    if (!(await this.locations.findById(businessId, locationId))) throw new NotFoundError("Location");
    return this.locations.members(businessId, locationId);
  }

  /** Replaces the list of members assigned to a location; every user must belong to the business. */
  async setMembers(tenant: MembershipContext, locationId: string, userIds: string[]) {
    const { businessId } = tenant;
    if (!(await this.locations.findById(businessId, locationId))) throw new NotFoundError("Location");
    if ((await this.locations.countMemberships(businessId, userIds)) !== userIds.length) {
      throw new ValidationError([{ path: "userIds", message: "Every user must be a member of this business" }]);
    }
    await this.transaction(async ({ locations, audit }) => {
      await locations.replaceMembers(businessId, locationId, userIds);
      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "location.staff_set",
        targetType: "location",
        targetId: locationId,
        data: { userIds },
      });
    });
    return this.listMembers(businessId, locationId);
  }

  /** Points of sale need coordinates (orders are routed by distance); coordinates come in pairs. */
  private assertCoordinates(type: Location["type"], latitude: number | null, longitude: number | null): void {
    if ((latitude === null) !== (longitude === null)) {
      throw new ValidationError([{ path: "latitude", message: "Provide both latitude and longitude, or neither" }]);
    }
    if (type === "POINT_OF_SALE" && latitude === null) {
      throw new ValidationError([{ path: "latitude", message: "A point of sale needs coordinates" }]);
    }
  }

  private async assertCodeFree(businessId: string, code: string, exceptId?: string): Promise<void> {
    if (await this.locations.codeExists(businessId, code, exceptId)) {
      throw new ConflictError("Another location already uses this code", "CODE_TAKEN");
    }
  }
}
