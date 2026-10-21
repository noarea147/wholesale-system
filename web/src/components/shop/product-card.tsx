"use client";

import type { PublicProduct } from "@commerce/sdk";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { lowestPrice } from "@/lib/pricing";
import { Badge } from "../ui/feedback";
import { Price } from "../ui/money";

export function ProductCard({ product, shopSlug }: { product: PublicProduct; shopSlug: string }) {
  const t = useTranslations("shop");
  const image = product.images[0];
  const price = lowestPrice(product);
  const inStock = product.variants.some((v) => v.inStock);
  const traded = product.variants.some((v) => v.tiers.length > 0);
  // Listed for a vehicle: the shop's note for the item that fits ("3.75 L").
  const fitment = product.variants.find((v) => v.fitmentNote)?.fitmentNote;
  return (
    <Link href={`/shops/${shopSlug}/products/${product.slug}`} className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:shadow-md">
      <div className="aspect-square bg-slate-100">
        {image ? (
          <img src={image.thumbnailUrl} alt={image.alt || product.name} loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-3xl font-bold text-slate-300">{product.name.slice(0, 1)}</div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 text-sm font-medium text-slate-900 group-hover:text-brand-700">{product.name}</h3>
        {fitment && <p className="line-clamp-2 text-xs text-emerald-700">{fitment}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          {price && (
            <span className="text-sm font-semibold text-slate-900">
              {product.variants.length > 1 ? `${t("from")} ` : ""}
              <Price money={price} />
            </span>
          )}
          {!inStock ? <Badge tone="warning">{t("outOfStock")}</Badge> : traded ? <Badge tone="brand">{t("tradePrice")}</Badge> : null}
        </div>
      </div>
    </Link>
  );
}
