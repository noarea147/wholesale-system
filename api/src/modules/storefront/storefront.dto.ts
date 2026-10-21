import type { Variant } from "@prisma/client";
import { money, type Money } from "../../lib/money.js";
import type { ProductWithDetails } from "../catalog/products/product.repository.js";
import { toImageDto, type ImageDto } from "../media/image-urls.js";
import { effectiveTiers, type PriceTier } from "../pricing/price-resolver.js";

export interface PublicVariantDto {
  id: string;
  sku: string;
  name: string;
  options: Record<string, string>;
  /** Retail price: what anyone pays for one unit. */
  price: Money;
  compareAtPrice: Money | null;
  /** The viewer's negotiated quantity breaks; empty for retail viewers. Never above retail. */
  tiers: { minQuantity: number; unitPrice: Money }[];
  /** Available at some location that sells online. */
  inStock: boolean;
  minOrderQuantity: number;
  /** Only when listing by vehicle and this item fits it: the business's note ("4.2 L"); may be empty. */
  fitmentNote?: string;
}

export interface PublicProductDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  categoryId: string | null;
  images: ImageDto[];
  variants: PublicVariantDto[];
}

function toPublicVariant(variant: Variant, currency: string, tiers: PriceTier[], inStock: boolean, fitmentNote?: string): PublicVariantDto {
  return {
    id: variant.id,
    sku: variant.sku,
    name: variant.name,
    options: variant.options as Record<string, string>,
    price: money(variant.price, currency),
    compareAtPrice: variant.compareAtPrice === null ? null : money(variant.compareAtPrice, currency),
    tiers: effectiveTiers(variant.price, tiers).map((tier) => ({
      minQuantity: tier.minQuantity,
      unitPrice: money(tier.unitPrice, currency),
    })),
    inStock,
    minOrderQuantity: variant.minOrderQuantity,
    ...(fitmentNote === undefined ? {} : { fitmentNote }),
  };
}

export function toPublicProductDto(
  product: ProductWithDetails,
  currency: string,
  tiersByVariant: Map<string, PriceTier[]>,
  inStock: Set<string>,
  fitmentNotes?: Map<string, string>,
): PublicProductDto {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    categoryId: product.categoryId,
    images: product.images.map(toImageDto),
    variants: product.variants.map((variant) =>
      toPublicVariant(variant, currency, tiersByVariant.get(variant.id) ?? [], inStock.has(variant.id), fitmentNotes?.get(variant.id)),
    ),
  };
}
