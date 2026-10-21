import { z } from "zod";
import { amountSchema } from "../../../lib/money.js";
import { pageQuerySchema } from "../../../lib/pagination.js";
import { slugSchema } from "../categories/category.schemas.js";

const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/, "SKU may contain letters, numbers, dot, dash and underscore");

const optionsSchema = z
  .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(80))
  .refine((options) => Object.keys(options).length <= 5, { message: "At most 5 options per variant" });

const variantFields = {
  sku: skuSchema,
  name: z.string().trim().min(1).max(120),
  options: optionsSchema.optional(),
  price: amountSchema,
  compareAtPrice: amountSchema.nullable().optional(),
  position: z.number().int().min(0).max(10_000).optional(),
  minOrderQuantity: z.number().int().min(1).max(10_000).optional(),
  /** Alert staff when a location's available stock falls to this level; null: no alert. */
  reorderLevel: z.number().int().min(0).max(1_000_000).nullable().optional(),
};

export const createVariantSchema = z.strictObject(variantFields);

export const updateVariantSchema = z
  .strictObject({
    sku: variantFields.sku.optional(),
    name: variantFields.name.optional(),
    options: variantFields.options,
    price: variantFields.price.optional(),
    compareAtPrice: variantFields.compareAtPrice,
    position: variantFields.position,
    minOrderQuantity: variantFields.minOrderQuantity,
    reorderLevel: variantFields.reorderLevel,
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

/** Images are verified uploads of this business (see /uploads), never arbitrary links. */
const imageSchema = z.strictObject({
  uploadId: z.uuid(),
  alt: z.string().trim().max(200).default(""),
});

export const replaceImagesSchema = z.strictObject({
  images: z
    .array(imageSchema)
    .max(10)
    .refine((images) => new Set(images.map((image) => image.uploadId)).size === images.length, {
      message: "Each image may appear only once",
    }),
});

const productFields = {
  name: z.string().trim().min(1).max(200),
  slug: slugSchema,
  description: z.string().trim().max(10_000),
  categoryId: z.uuid().nullable(),
  /** VAT override in basis points; null = business default. */
  vatRateBps: z.number().int().min(0).max(10_000).nullable(),
};

export const createProductSchema = z.strictObject({
  name: productFields.name,
  slug: productFields.slug.optional(),
  description: productFields.description.optional(),
  categoryId: productFields.categoryId.optional(),
  vatRateBps: productFields.vatRateBps.optional(),
  variants: z.array(createVariantSchema).max(50).optional(),
});

export const updateProductSchema = z
  .strictObject({
    name: productFields.name.optional(),
    slug: productFields.slug.optional(),
    description: productFields.description.optional(),
    categoryId: productFields.categoryId.optional(),
    vatRateBps: productFields.vatRateBps.optional(),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to update" });

export const listProductsQuerySchema = pageQuerySchema.extend({
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  categoryId: z.uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const productParamsSchema = z.object({ businessId: z.uuid(), productId: z.uuid() });
export const variantParamsSchema = productParamsSchema.extend({ variantId: z.uuid() });

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateVariantInput = z.infer<typeof createVariantSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
