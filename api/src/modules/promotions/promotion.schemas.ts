import { z } from "zod";
import { amountSchema } from "../../lib/money.js";

const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/, "Code: 3–32 letters, numbers, dash or underscore");

/** ISO 8601 with a time zone, e.g. "2026-11-01T00:00:00+01:00": no guessing which midnight was meant. */
const dateTimeSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const createPromotionSchema = z
  .strictObject({
    code: codeSchema,
    kind: z.enum(["PERCENT", "FIXED_AMOUNT"]),
    /** PERCENT: basis points (1000 = 10%). FIXED_AMOUNT: minor units. */
    value: z.number().int().positive(),
    minSubtotal: amountSchema.nullable().optional(),
    startsAt: dateTimeSchema.nullable().optional(),
    endsAt: dateTimeSchema.nullable().optional(),
    maxRedemptions: z.number().int().positive().nullable().optional(),
    oncePerCustomer: z.boolean().optional(),
  })
  .refine((p) => p.kind !== "PERCENT" || p.value <= 10_000, { message: "A percentage cannot exceed 100%", path: ["value"] })
  .refine((p) => !p.startsAt || !p.endsAt || p.endsAt > p.startsAt, { message: "endsAt must be after startsAt", path: ["endsAt"] });

export const updatePromotionSchema = z
  .strictObject({
    status: z.enum(["ACTIVE", "DISABLED"]).optional(),
    endsAt: dateTimeSchema.nullable().optional(),
    maxRedemptions: z.number().int().positive().nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const promotionParamsSchema = z.object({ businessId: z.uuid(), promotionId: z.uuid() });
