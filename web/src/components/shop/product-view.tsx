"use client";

import type { PublicProduct } from "@commerce/sdk";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApi, useSession } from "@/lib/api/client";
import { unitPriceFor } from "@/lib/pricing";
import { Button, ButtonLink } from "../ui/button";
import { Alert, Badge } from "../ui/feedback";
import { inputClass } from "../ui/form";
import { Price } from "../ui/money";
import { useCart, useShop } from "./shop-context";

export function ProductView({ initial }: { initial: { product: PublicProduct; pricing: "RETAIL" | "WHOLESALE" } }) {
  const t = useTranslations("shop");
  const api = useApi();
  const { slug } = useShop();
  const { status, user } = useSession();
  const viewer = status === "signedIn" ? user?.id : "visitor";
  const query = useQuery({
    queryKey: ["product", slug, initial.product.slug, viewer],
    queryFn: () => api.shop(slug).product(initial.product.slug),
    ...(viewer === "visitor" ? { initialData: initial } : {}),
    enabled: status !== "loading",
  });
  const { product, pricing } = query.data ?? initial;

  const firstAvailable = product.variants.find((v) => v.inStock) ?? product.variants[0]!;
  const [variantId, setVariantId] = useState(firstAvailable.id);
  const variant = product.variants.find((v) => v.id === variantId) ?? firstAvailable;
  const [quantity, setQuantity] = useState(variant.minOrderQuantity);
  const [image, setImage] = useState(0);
  const [added, setAdded] = useState(false);
  const cart = useCart();

  const qty = Math.max(quantity, variant.minOrderQuantity);
  const unit = unitPriceFor(variant, qty);
  const shown = product.images[image] ?? product.images[0];

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="space-y-3">
        <div className="aspect-square overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
          {shown ? (
            <img src={shown.url} alt={shown.alt || product.name} className="size-full object-contain" />
          ) : (
            <div className="grid size-full place-items-center text-6xl font-bold text-slate-300">{product.name.slice(0, 1)}</div>
          )}
        </div>
        {product.images.length > 1 && (
          <div className="flex gap-2 overflow-x-auto">
            {product.images.map((img, i) => (
              <button key={img.url} type="button" onClick={() => setImage(i)} aria-pressed={i === image} className="size-16 shrink-0 overflow-hidden rounded-lg border-2 border-transparent aria-pressed:border-brand-500">
                <img src={img.thumbnailUrl} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{product.name}</h1>
          <div className="mt-3 flex flex-wrap items-baseline gap-3">
            <Price money={unit} className="text-2xl font-semibold" />
            {unit.amount < variant.price.amount && <Price money={variant.price} className="text-slate-400 line-through" />}
            {variant.compareAtPrice && variant.compareAtPrice.amount > variant.price.amount && unit.amount === variant.price.amount && (
              <Price money={variant.compareAtPrice} className="text-slate-400 line-through" />
            )}
            {pricing === "WHOLESALE" && <Badge tone="brand">{t("tradePrice")}</Badge>}
          </div>
        </div>

        {product.variants.length > 1 && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">{t("option")}</legend>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={v.id === variant.id}
                  onClick={() => {
                    setVariantId(v.id);
                    setQuantity(v.minOrderQuantity);
                    setAdded(false);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-brand-700"
                >
                  {v.name}
                  {!v.inStock && <span className="ms-1 text-xs text-slate-400">({t("outOfStock")})</span>}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {variant.tiers.length > 0 && (
          <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm">
            <p className="font-medium text-brand-700">{t("quantityBreaks")}</p>
            <ul className="mt-2 space-y-1">
              {variant.tiers.map((tier) => (
                <li key={tier.minQuantity} className="flex justify-between gap-4">
                  <span>{t("fromQuantity", { quantity: tier.minQuantity })}</span>
                  <Price money={tier.unitPrice} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">{t("quantity")}</span>
            <input
              type="number"
              inputMode="numeric"
              min={variant.minOrderQuantity}
              max={9999}
              value={quantity}
              onChange={(e) => {
                setQuantity(Number(e.target.value) || variant.minOrderQuantity);
                setAdded(false);
              }}
              className={`${inputClass} w-28`}
            />
          </label>
          <Button
            size="lg"
            disabled={!variant.inStock}
            onClick={() => {
              cart.add({
                variantId: variant.id,
                quantity: qty,
                productSlug: product.slug,
                productName: product.name,
                variantName: variant.name,
                unitPrice: variant.price,
                imageUrl: product.images[0]?.thumbnailUrl ?? null,
                minOrderQuantity: variant.minOrderQuantity,
              });
              setAdded(true);
            }}
          >
            {variant.inStock ? t("addToCart") : t("outOfStock")}
          </Button>
        </div>
        {variant.minOrderQuantity > 1 && <p className="text-sm text-slate-500">{t("minimumQuantity", { quantity: variant.minOrderQuantity })}</p>}
        {added && (
          <Alert tone="success">
            <span className="flex flex-wrap items-center justify-between gap-3">
              {t("added")}
              <ButtonLink href={`/shops/${slug}/cart`} size="sm">
                {t("viewCart")}
              </ButtonLink>
            </span>
          </Alert>
        )}
        {product.description && <div className="whitespace-pre-line border-t border-slate-200 pt-6 text-sm leading-relaxed text-slate-700">{product.description}</div>}
        <p className="text-xs text-slate-400">
          {t("sku")}: {variant.sku}
        </p>
      </div>
    </div>
  );
}
