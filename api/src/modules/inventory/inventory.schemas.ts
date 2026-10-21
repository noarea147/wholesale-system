import { StockMovementType } from "@prisma/client";
import { z } from "zod";
import { pageQuerySchema } from "../../lib/pagination.js";

const quantitySchema = z.number().int().min(1).max(1_000_000);

/** Lines must name each variant once, so a typo cannot double-count stock. */
function uniqueVariants<T extends { variantId: string }>(lines: T[]): boolean {
  return new Set(lines.map((line) => line.variantId)).size === lines.length;
}

const linesSchema = z
  .array(z.strictObject({ variantId: z.uuid(), quantity: quantitySchema }))
  .min(1)
  .max(200)
  .refine(uniqueVariants, { message: "Each variant may appear only once" });

export const receiveStockSchema = z.strictObject({
  lines: linesSchema,
  reference: z.string().trim().max(100).optional(), // e.g. supplier delivery note number
  note: z.string().trim().max(500).optional(),
});

export const adjustStockSchema = z.strictObject({
  reason: z.enum(["STOCK_COUNT", "DAMAGED", "LOST", "FOUND", "OTHER"]),
  note: z.string().trim().max(500).optional(),
  lines: z
    .array(z.strictObject({ variantId: z.uuid(), countedQuantity: z.number().int().min(0).max(10_000_000) }))
    .min(1)
    .max(200)
    .refine(uniqueVariants, { message: "Each variant may appear only once" }),
});

export const createTransferSchema = z
  .strictObject({
    fromLocationId: z.uuid(),
    toLocationId: z.uuid(),
    note: z.string().trim().max(500).optional(),
    lines: linesSchema,
  })
  .refine((body) => body.fromLocationId !== body.toLocationId, {
    message: "Source and destination must differ",
    path: ["toLocationId"],
  });

export const listStockQuerySchema = pageQuerySchema.extend({ q: z.string().trim().min(1).max(100).optional() });

export const listMovementsQuerySchema = pageQuerySchema.extend({
  locationId: z.uuid().optional(),
  variantId: z.uuid().optional(),
  type: z.enum(StockMovementType).optional(),
});

export const listTransfersQuerySchema = pageQuerySchema.extend({
  status: z.enum(["IN_TRANSIT", "RECEIVED", "CANCELLED"]).optional(),
});

export const stockParamsSchema = z.object({ businessId: z.uuid(), locationId: z.uuid() });
export const variantStockParamsSchema = z.object({ businessId: z.uuid(), variantId: z.uuid() });
export const transferParamsSchema = z.object({ businessId: z.uuid(), transferId: z.uuid() });

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
