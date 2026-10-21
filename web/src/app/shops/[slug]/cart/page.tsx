"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCart, useShop } from "@/components/shop/shop-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";

export default function CartPage() {
  const t = useTranslations("cart");
  const { slug, currency, name } = useShop();
  const title = <PageTitle title={`${t("title")} · ${name}`} />;
  const cart = useCart();

  if (cart.lines.length === 0) {
    return (
      <>
      {title}
      <EmptyState title={t("empty")} action={<ButtonLink href={`/shops/${slug}`}>{t("browse")}</ButtonLink>}>
        {t("emptyHint")}
      </EmptyState>
      </>
    );
  }
  const estimate = cart.lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
  return (
    <div className="mx-auto max-w-3xl">
      {title}
      <PageHeader title={t("title")} />
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {cart.lines.map((line) => (
          <li key={line.variantId} className="flex gap-4 p-4">
            <div className="size-20 shrink-0 overflow-hidden rounded-lg bg-slate-100">
              {line.imageUrl && <img src={line.imageUrl} alt="" className="size-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <Link href={`/shops/${slug}/products/${line.productSlug}`} className="font-medium text-slate-900 hover:underline">
                {line.productName}
              </Link>
              <p className="text-sm text-slate-500">{line.variantName}</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-slate-500">{t("quantity")}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={line.minOrderQuantity}
                    max={9999}
                    value={line.quantity}
                    onChange={(e) => cart.setQuantity(line.variantId, Math.max(Number(e.target.value) || 0, line.minOrderQuantity))}
                    className={`${inputClass} w-24`}
                  />
                </label>
                <Button variant="ghost" size="sm" onClick={() => cart.setQuantity(line.variantId, 0)}>
                  {t("remove")}
                </Button>
              </div>
            </div>
            <Price money={{ amount: line.unitPrice.amount * line.quantity, currency }} className="font-medium" />
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-col items-end gap-3">
        <p className="text-lg">
          {t("estimate")} <Price money={{ amount: estimate, currency }} className="font-semibold" />
        </p>
        <p className="text-sm text-slate-500">{t("estimateHint")}</p>
        <ButtonLink href={`/shops/${slug}/checkout`} size="lg">
          {t("checkout")}
        </ButtonLink>
      </div>
    </div>
  );
}
