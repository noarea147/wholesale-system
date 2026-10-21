import { z } from "zod";

const day = z.iso.date();

export const salesQuerySchema = z
  .object({ from: day.optional(), to: day.optional(), locationId: z.uuid().optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from must be before to", path: ["to"] });

export const lowStockQuerySchema = z.object({ locationId: z.uuid().optional() });
