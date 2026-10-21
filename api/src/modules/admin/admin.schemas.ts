import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";

export const searchSchema = z.string().trim().min(1).max(100).optional();
export const businessesQuerySchema = pageQuerySchema.extend({ q: searchSchema, status: z.enum(["ACTIVE", "SUSPENDED"]).optional() });
export const usersQuerySchema = pageQuerySchema.extend({ q: searchSchema, status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]).optional() });
export const auditQuerySchema = pageQuerySchema.extend({
  businessId: z.uuid().optional(),
  actorUserId: z.uuid().optional(),
  targetId: z.uuid().optional(),
  action: z.string().trim().min(1).max(60).regex(/^[a-z_.]+$/).optional(),
});
export const ordersQuerySchema = pageQuerySchema.extend({
  q: searchSchema,
  status: z.enum(["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"]).optional(),
  businessId: z.uuid().optional(),
  escalated: z.stringbool().optional(),
});
export const emailsQuerySchema = pageQuerySchema.extend({ q: searchSchema, status: z.enum(["PENDING", "SENT", "FAILED"]).optional() });
export const idSchema = z.object({ id: z.uuid() });
export const reasonSchema = z.string().trim().min(3).max(500);
export const businessStatusSchema = z.strictObject({ status: z.enum(["ACTIVE", "SUSPENDED"]), reason: reasonSchema });
export const userStatusSchema = z.strictObject({ status: z.enum(["ACTIVE", "SUSPENDED"]), reason: reasonSchema });
export const reasonBodySchema = z.strictObject({ reason: reasonSchema });
export const platformRoleSchema = z.strictObject({ platformRole: z.enum(["ADMIN", "USER"]), reason: reasonSchema });
