import { z } from "zod";
import { amountSchema } from "../../lib/money.js";

const nameSchema = z.string().trim().min(1).max(80);

export const createPriceListSchema = z.strictObject({
  name: nameSchema,
  minOrderAmount: amountSchema.nullable().optional(),
});

export const updatePriceListSchema = z
  .strictObject({
    name: nameSchema.optional(),
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
    minOrderAmount: amountSchema.nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

/** An empty list removes the variant from the price list. */
export const setTiersSchema = z.strictObject({
  tiers: z
    .array(z.strictObject({ minQuantity: z.number().int().min(1).max(1_000_000), unitPrice: amountSchema }))
    .max(10)
    .refine((tiers) => new Set(tiers.map((tier) => tier.minQuantity)).size === tiers.length, {
      message: "Each tier needs a different minQuantity",
    }),
});

export const priceListParamsSchema = z.object({ businessId: z.uuid(), priceListId: z.uuid() });
export const tierParamsSchema = priceListParamsSchema.extend({ variantId: z.uuid() });
