import { z } from "zod";
import { emailSchema } from "../users/user.schemas.js";

export const inviteSchema = z.strictObject({ email: emailSchema, role: z.enum(["OWNER", "MANAGER", "STAFF"]) });
export const invitationParamsSchema = z.object({ businessId: z.uuid(), invitationId: z.uuid() });
export const tokenSchema = z.strictObject({ token: z.string().min(20).max(200) });
export const tokenQuerySchema = z.object({ token: z.string().min(20).max(200) });
