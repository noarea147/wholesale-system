import { z } from "zod";
import { phoneSchema } from "../users/user.schemas.js";
import { openingHoursSchema } from "../dispatch/opening-hours.js";

const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/, "Code: 2–32 letters, numbers or dashes");

const editableFields = {
  name: z.string().trim().min(1).max(120),
  code: codeSchema,
  phone: phoneSchema.nullable(),
  addressLine: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(100),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2 country code"),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  sellsOnline: z.boolean(),
  deliveryRadiusKm: z.number().positive().max(1000).nullable(),
  /** null = always open. */
  openingHours: openingHoursSchema.nullable(),
};

export const createLocationSchema = z.strictObject({
  type: z.enum(["WAREHOUSE", "POINT_OF_SALE"]),
  name: editableFields.name,
  code: editableFields.code,
  phone: editableFields.phone.optional(),
  addressLine: editableFields.addressLine,
  city: editableFields.city,
  country: editableFields.country,
  latitude: editableFields.latitude.optional(),
  longitude: editableFields.longitude.optional(),
  sellsOnline: editableFields.sellsOnline.optional(),
  deliveryRadiusKm: editableFields.deliveryRadiusKm.optional(),
  openingHours: editableFields.openingHours.optional(),
});

/** The type is fixed at creation: a warehouse does not silently become a shop. */
export const updateLocationSchema = z
  .strictObject({
    name: editableFields.name.optional(),
    code: editableFields.code.optional(),
    phone: editableFields.phone.optional(),
    addressLine: editableFields.addressLine.optional(),
    city: editableFields.city.optional(),
    country: editableFields.country.optional(),
    latitude: editableFields.latitude.optional(),
    longitude: editableFields.longitude.optional(),
    sellsOnline: editableFields.sellsOnline.optional(),
    deliveryRadiusKm: editableFields.deliveryRadiusKm.optional(),
    openingHours: editableFields.openingHours.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const setLocationMembersSchema = z.strictObject({
  userIds: z
    .array(z.uuid())
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Duplicate user IDs" }),
});

export const locationParamsSchema = z.object({ businessId: z.uuid(), locationId: z.uuid() });

export type CreateLocationInput = z.infer<typeof createLocationSchema>;
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;
