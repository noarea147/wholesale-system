import { z } from "zod";

export const invoiceParamsSchema = z.object({ businessId: z.uuid(), invoiceId: z.uuid() });
export const myInvoiceParamsSchema = z.object({ orderId: z.uuid() });
export const guestInvoiceParamsSchema = z.object({ shopSlug: z.string().min(1).max(80), orderId: z.uuid() });
export const guestTokenSchema = z.string({ message: "Order token is required" }).min(20).max(200);
