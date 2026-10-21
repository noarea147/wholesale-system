import { z } from "zod";

export const requestUploadSchema = z.strictObject({
  purpose: z.literal("PRODUCT_IMAGE"),
  contentType: z.string().trim().toLowerCase().max(100),
});

export const uploadParamsSchema = z.object({ businessId: z.uuid(), uploadId: z.uuid() });
