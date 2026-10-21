import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";
import { phoneSchema } from "../users/user.schemas.js";

export const applySchema = z.strictObject({
  companyName: z.string().trim().min(2).max(200),
  taxId: z.string().trim().min(3).max(50).optional(),
  phone: phoneSchema,
  message: z.string().trim().max(1000).optional(),
});
export const shopParamsSchema = z.object({ shopSlug: z.string().min(1).max(80) });
export const myParamsSchema = z.object({ applicationId: z.uuid() });
export const businessParamsSchema = z.object({ businessId: z.uuid(), applicationId: z.uuid() });
export const listQuerySchema = pageQuerySchema.extend({ status: z.enum(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"]).optional() });
export const approveSchema = z.strictObject({ priceListId: z.uuid(), note: z.string().trim().max(500).optional() });
export const rejectSchema = z.strictObject({ reason: z.string().trim().min(3).max(500) });
