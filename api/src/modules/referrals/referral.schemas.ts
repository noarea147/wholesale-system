import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";
import { emailSchema } from "../users/user.schemas.js";

const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,16}$/, "Code: 4–16 letters or numbers");

/** Basis points: 500 = 5%. Capped at 50%. */
const commissionSchema = z.number().int().min(0).max(5000);

export const createReferralSchema = z.strictObject({
  partnerEmail: emailSchema,
  commissionBps: commissionSchema,
  code: codeSchema.optional(),
  locationId: z.uuid().nullable().optional(),
});

export const updateReferralSchema = z
  .strictObject({
    status: z.enum(["ACTIVE", "DISABLED"]).optional(),
    commissionBps: commissionSchema.optional(),
    locationId: z.uuid().nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const payoutSchema = z.strictObject({
  amount: z.number().int().positive(),
  note: z.string().trim().min(1).max(300),
});

export const referralParamsSchema = z.object({ businessId: z.uuid(), referralId: z.uuid() });
export const myReferralParamsSchema = z.object({ referralId: z.uuid() });
export const entriesQuerySchema = pageQuerySchema;

export type CreateReferralInput = z.infer<typeof createReferralSchema>;
export type UpdateReferralInput = z.infer<typeof updateReferralSchema>;
