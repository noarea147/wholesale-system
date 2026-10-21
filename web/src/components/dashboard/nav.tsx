"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBusiness, type Role } from "./business-context";

const SECTIONS: { path: string; key: "orders" | "products" | "stock" | "locations" | "customers" | "priceLists" | "promotions" | "referrals" | "invoices" | "reports" | "team" | "settings" | "activity"; min: Role }[] = [
  { path: "orders", key: "orders", min: "STAFF" },
  { path: "products", key: "products", min: "STAFF" },
  { path: "stock", key: "stock", min: "STAFF" },
  { path: "locations", key: "locations", min: "STAFF" },
  { path: "customers", key: "customers", min: "MANAGER" },
  { path: "price-lists", key: "priceLists", min: "MANAGER" },
  { path: "promotions", key: "promotions", min: "MANAGER" },
  { path: "referrals", key: "referrals", min: "MANAGER" },
  { path: "invoices", key: "invoices", min: "MANAGER" },
  { path: "reports", key: "reports", min: "MANAGER" },
  { path: "team", key: "team", min: "STAFF" },
  { path: "settings", key: "settings", min: "OWNER" },
  { path: "activity", key: "activity", min: "OWNER" },
];

export function DashboardNav() {
  const t = useTranslations("dashboard.nav");
  const { base, can } = useBusiness();
  const pathname = usePathname();
  const items = SECTIONS.filter((s) => can(s.min));
  const link = (s: (typeof SECTIONS)[number], compact: boolean) => {
    const href = `${base}/${s.path}`;
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={s.path}
        href={href}
        aria-current={active ? "page" : undefined}
        className={
          compact
            ? "rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-slate-600 aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
            : "block rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-700"
        }
      >
        {t(s.key)}
      </Link>
    );
  };
  return (
    <>
      <nav className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:hidden">{items.map((s) => link(s, true))}</nav>
      <nav className="hidden w-52 shrink-0 space-y-1 lg:block">{items.map((s) => link(s, false))}</nav>
    </>
  );
}
