import { z } from "zod";

const fields = {
  label: z.string().trim().min(1).max(60),
  address: z.string().trim().min(3).max(300),
  city: z.string().trim().min(1).max(100),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  isDefault: z.boolean().optional(),
};

export const createAddressSchema = z.strictObject(fields);
export const updateAddressSchema = z
  .strictObject({
    label: fields.label.optional(),
    address: fields.address.optional(),
    city: fields.city.optional(),
    latitude: fields.latitude.optional(),
    longitude: fields.longitude.optional(),
    isDefault: fields.isDefault,
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" })
  .refine((body) => (body.latitude === undefined) === (body.longitude === undefined), { message: "Send latitude and longitude together", path: ["latitude"] });
export const addressParamsSchema = z.object({ addressId: z.uuid() });

export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
