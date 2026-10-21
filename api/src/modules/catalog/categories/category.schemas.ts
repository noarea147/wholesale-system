import { z } from "zod";

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single dashes")
  .max(60);

const nameSchema = z.string().trim().min(1).max(80);
const positionSchema = z.number().int().min(0).max(10_000);

export const createCategorySchema = z.strictObject({
  name: nameSchema,
  slug: slugSchema.optional(),
  parentId: z.uuid().nullable().optional(),
  position: positionSchema.optional(),
});

export const updateCategorySchema = z
  .strictObject({
    name: nameSchema.optional(),
    slug: slugSchema.optional(),
    parentId: z.uuid().nullable().optional(),
    position: positionSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const categoryParamsSchema = z.object({ businessId: z.uuid(), categoryId: z.uuid() });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
