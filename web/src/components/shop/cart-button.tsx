"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCart, useShop } from "./shop-context";

export function CartButton() {
  const t = useTranslations("shop");
  const { slug } = useShop();
  const { count } = useCart();
  return (
    <Link href={`/shops/${slug}/cart`} className="relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100" aria-label={t("cartWithCount", { count })}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20" r="1.3" />
        <circle cx="17" cy="20" r="1.3" />
      </svg>
      <span className="hidden sm:inline">{t("cart")}</span>
      {count > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white tabular-nums" suppressHydrationWarning>{count}</span>}
    </Link>
  );
}
