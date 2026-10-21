import { z } from "zod";
import { amountSchema } from "../../lib/money.js";
import { pageQuerySchema } from "../../lib/pagination.js";
import { emailSchema, fullNameSchema, phoneSchema } from "../users/user.schemas.js";

const linesSchema = z
  .array(z.strictObject({ variantId: z.uuid(), quantity: z.number().int().min(1).max(10_000) }))
  .min(1)
  .max(100)
  .refine((lines) => new Set(lines.map((line) => line.variantId)).size === lines.length, {
    message: "Each variant may appear only once",
  });

const fulfilmentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("DELIVERY"),
    address: z.string().trim().min(3).max(300),
    city: z.string().trim().min(1).max(100),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  z.strictObject({ type: z.literal("PICKUP"), locationId: z.uuid() }),
]);

const codeSchema = z.string().trim().min(3).max(32);

/** What the shop needs to price an order: used as-is by the quote endpoint. */
export const quoteSchema = z.strictObject({
  lines: linesSchema,
  fulfilment: fulfilmentSchema,
  promoCode: codeSchema.optional(),
  referralCode: codeSchema.optional(),
});

export const checkoutSchema = z.strictObject({
  lines: linesSchema,
  fulfilment: fulfilmentSchema,
  promoCode: codeSchema.optional(),
  referralCode: codeSchema.optional(),
  contact: z.strictObject({
    name: fullNameSchema,
    phone: phoneSchema,
    email: emailSchema.optional(),
  }),
  note: z.string().trim().max(500).optional(),
  /** The total the customer saw. If prices moved since, checkout refuses instead of charging a surprise. */
  expectedTotal: amountSchema.optional(),
});

/** Client-generated, e.g. a UUID per checkout attempt. Retries reuse it. */
export const idempotencyKeySchema = z
  .string({ message: "Idempotency-Key header is required" })
  .regex(/^[A-Za-z0-9_-]{8,100}$/, "Idempotency-Key must be 8–100 letters, numbers, dashes or underscores");

export const staffActionSchema = z.strictObject({ note: z.string().trim().max(500).optional() });
export const staffCancelSchema = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export const rejectSchema = z.strictObject({ reason: z.string().trim().min(3).max(300) });
export const reassignSchema = z.strictObject({ locationId: z.uuid() });
export const customerCancelSchema = z.strictObject({ reason: z.string().trim().max(500).optional() });

export const listOrdersQuerySchema = pageQuerySchema.extend({
  status: z.enum(["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"]).optional(),
  locationId: z.uuid().optional(),
});

export const orderParamsSchema = z.object({ businessId: z.uuid(), orderId: z.uuid() });
export const shopOrderParamsSchema = z.object({ shopSlug: z.string().min(1).max(80), orderId: z.uuid() });
export const myOrderParamsSchema = z.object({ orderId: z.uuid() });
export const orderTokenSchema = z.string({ message: "X-Order-Token header is required" }).min(20).max(200);

export type QuoteInput = z.infer<typeof quoteSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** New quantities for some lines of an open order (0 removes a line), and why — the customer sees it. */
export const amendSchema = z.strictObject({
  lines: z
    .array(z.strictObject({ variantId: z.uuid(), quantity: z.number().int().min(0).max(100_000) }))
    .min(1)
    .max(200)
    .refine((lines) => new Set(lines.map((l) => l.variantId)).size === lines.length, { message: "Each item at most once" }),
  reason: z.string().trim().min(3).max(500),
});
