import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";

export const shopParamsSchema = z.object({ shopSlug: z.string().min(1).max(80) });
export const productParamsSchema = shopParamsSchema.extend({ productSlug: z.string().min(1).max(80) });
const vehicleName = z.string().trim().min(1).max(80);
const vehicleFields = {
  make: vehicleName.optional(),
  model: vehicleName.optional(),
  engine: vehicleName.optional(),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
};

export const listQuerySchema = pageQuerySchema
  .extend({
    category: z.string().min(1).max(80).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    ...vehicleFields,
  })
  .refine((q) => (q.make === undefined) === (q.model === undefined), { message: "Give both make and model", path: ["model"] })
  .refine((q) => q.model !== undefined || (q.engine === undefined && q.year === undefined), { message: "Choose the vehicle first", path: ["engine"] });

/** The vehicle picker: makes, then that make's models, then that model's engines. */
export const vehiclesQuerySchema = z
  .object({ make: vehicleName.optional(), model: vehicleName.optional() })
  .refine((q) => q.model === undefined || q.make !== undefined, { message: "Choose the make first", path: ["model"] });

export const shopsQuerySchema = pageQuerySchema.extend({ q: z.string().trim().min(1).max(100).optional() });
