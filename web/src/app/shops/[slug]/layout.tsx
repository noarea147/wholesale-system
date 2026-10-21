import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CartButton } from "@/components/shop/cart-button";
import { ReferralCapture } from "@/components/shop/referral-capture";
import { ShopProvider } from "@/components/shop/shop-context";
import { AccountMenu } from "@/components/site/account-menu";
import { LocaleSwitcher } from "@/components/site/locale-switcher";
import { inputClass } from "@/components/ui/form";
import { getShop } from "@/lib/api/shop.server";
import { serverConfig } from "@/lib/config.server";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const shop = await getShop((await params).slug);
  return { title: { default: shop.name, template: `%s · ${shop.name}` } };
}

export default async function ShopLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const shop = await getShop(slug);
  const t = await getTranslations("shop");
  const tn = await getTranslations("nav");
  return (
    <ShopProvider shop={shop}>
      <Suspense>
        <ReferralCapture />
      </Suspense>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
            <Link href={`/shops/${slug}`} className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900 md:flex-none">
              {shop.name}
            </Link>
            <form action={`/shops/${slug}`} className="ms-auto hidden max-w-sm flex-1 md:block" role="search">
              <input name="q" type="search" placeholder={t("searchPlaceholder")} aria-label={t("search")} className={inputClass} />
            </form>
            <div className="flex shrink-0 items-center gap-1">
              <CartButton />
              <AccountMenu />
            </div>
          </div>
          <form action={`/shops/${slug}`} className="px-4 pb-3 md:hidden" role="search">
            <input name="q" type="search" placeholder={t("searchPlaceholder")} aria-label={t("search")} className={inputClass} />
          </form>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-slate-500">
            <span>
              {shop.name} · {t("paymentNote")}
            </span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Link href={`/shops/${slug}/contact`} className="hover:text-slate-800">
                {t("contactLink")}
              </Link>
              <Link href={`/shops/${slug}/trade`} className="hover:text-slate-800">
                {t("tradeLink")}
              </Link>
              <Link href="/legal/terms" className="hover:text-slate-800">{tn("terms")}</Link>
              <Link href="/legal/privacy" className="hover:text-slate-800">{tn("privacy")}</Link>
              <LocaleSwitcher />
              <span>{t("poweredBy", { platform: serverConfig().platformName })}</span>
            </span>
          </div>
        </footer>
      </div>
    </ShopProvider>
  );
}
