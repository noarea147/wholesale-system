import { z } from "zod";
import { emailSchema, phoneSchema } from "../users/user.schemas.js";

const oneLine = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[\r\n]/.test(v), { message: "One line only" });

export const contactSchema = z.strictObject({
  name: oneLine(120),
  email: emailSchema,
  phone: phoneSchema.optional(),
  orderNumber: z.number().int().positive().optional(),
  message: z.string().trim().min(10).max(3_000),
});

export const contactParamsSchema = z.object({ shopSlug: z.string().min(1).max(80) });
