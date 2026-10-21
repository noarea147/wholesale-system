import { z } from "zod";

export const returnSchema = z.strictObject({
  lines: z
    .array(z.strictObject({ variantId: z.uuid(), quantity: z.number().int().min(1).max(100_000) }))
    .max(200)
    .refine((lines) => new Set(lines.map((l) => l.variantId)).size === lines.length, { message: "Each item at most once" }),
  reason: z.string().trim().min(3).max(500),
  restock: z.boolean(),
  refundDelivery: z.boolean().optional(),
});

export const returnParamsSchema = z.object({ businessId: z.uuid(), orderId: z.uuid() });
export const creditNoteParamsSchema = z.object({ businessId: z.uuid(), creditNoteId: z.uuid() });
export const myCreditNoteParamsSchema = z.object({ orderId: z.uuid(), creditNoteId: z.uuid() });
export const guestCreditNoteParamsSchema = z.object({ shopSlug: z.string().min(1).max(80), orderId: z.uuid(), creditNoteId: z.uuid() });
