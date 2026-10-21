import type { Variant } from "@prisma/client";
import { money, type Money } from "../../../lib/money.js";
import type { ProductWithDetails } from "./product.repository.js";
import { toImageDto, type ImageDto } from "../../media/image-urls.js";

export interface VariantDto {
  id: string;
  sku: string;
  name: string;
  options: Record<string, string>;
  price: Money;
  compareAtPrice: Money | null;
  status: Variant["status"];
  position: number;
  minOrderQuantity: number;
  reorderLevel: number | null;
}

export interface ProductDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: ProductWithDetails["status"];
  categoryId: string | null;
  vatRateBps: number | null;
  variants: VariantDto[];
  /** With `uploadId`: the dashboard sends these back to keep, reorder or drop images. */
  images: (ImageDto & { uploadId: string })[];
  createdAt: string;
  updatedAt: string;
}

export function toVariantDto(variant: Variant, currency: string): VariantDto {
  return {
    id: variant.id,
    sku: variant.sku,
    name: variant.name,
    options: variant.options as Record<string, string>,
    price: money(variant.price, currency),
    compareAtPrice: variant.compareAtPrice === null ? null : money(variant.compareAtPrice, currency),
    status: variant.status,
    position: variant.position,
    minOrderQuantity: variant.minOrderQuantity,
    reorderLevel: variant.reorderLevel,
  };
}

export function toProductDto(product: ProductWithDetails, currency: string): ProductDto {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    status: product.status,
    categoryId: product.categoryId,
    vatRateBps: product.vatRateBps,
    variants: product.variants.map((variant) => toVariantDto(variant, currency)),
    images: product.images.map((image) => ({ uploadId: image.uploadId, ...toImageDto(image) })),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}
