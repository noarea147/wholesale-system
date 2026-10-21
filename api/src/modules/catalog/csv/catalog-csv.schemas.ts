import { z } from "zod";

export const importQuerySchema = z.object({ dryRun: z.stringbool().default(false) });
export const csvBodySchema = z.string({ message: "Send the CSV as the request body (Content-Type: text/csv)" }).min(1);
