import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";
import { emailSchema } from "../users/user.schemas.js";

export const addCustomerSchema = z.strictObject({
  email: emailSchema,
  priceListId: z.uuid().nullable().optional(),
});

export const updateCustomerSchema = z
  .strictObject({
    priceListId: z.uuid().nullable().optional(),
    status: z.enum(["ACTIVE", "BLOCKED"]).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const listCustomersQuerySchema = pageQuerySchema.extend({ priceListId: z.uuid().optional() });

export const customerParamsSchema = z.object({ businessId: z.uuid(), customerId: z.uuid() });
