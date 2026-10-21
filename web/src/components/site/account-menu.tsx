"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useApi, useSession } from "@/lib/api/client";
import { withNext } from "@/lib/navigation";
import { ButtonLink } from "../ui/button";

/** Sign-in links for visitors; account, dashboard (and admin) links for signed-in users. */
export function AccountMenu() {
  const t = useTranslations("nav");
  const { status, user } = useSession();
  const api = useApi();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  if (status === "loading") return <div className="h-8 w-24 animate-pulse rounded-lg bg-slate-100" />;
  if (status === "signedOut" || !user) {
    return (
      <div className="flex items-center gap-2">
        <ButtonLink href={withNext("/login", pathname)} variant="ghost" size="sm">
          {t("signIn")}
        </ButtonLink>
        {/* Phones: only "sign in" (the page there offers to create an account), so the shop name keeps its room. */}
        <span className="hidden sm:block">
          <ButtonLink href={withNext("/register", pathname)} size="sm">
            {t("register")}
          </ButtonLink>
        </span>
      </div>
    );
  }

  const links = [
    { href: "/account", label: t("account") },
    { href: "/account/orders", label: t("orders") },
    { href: "/dashboard", label: t("dashboard") },
    ...(user.platformRole === "ADMIN" ? [{ href: "/admin", label: t("admin") }] : []),
  ];
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
      >
        <span className="grid size-7 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
          {user.fullName.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-32 truncate sm:inline">{user.fullName}</span>
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-2 w-52 rounded-xl border border-slate-200 bg-white py-1 shadow-lg" onClick={() => setOpen(false)}>
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
              {link.label}
            </Link>
          ))}
          <button
            type="button"
            className="block w-full px-4 py-2 text-start text-sm text-slate-700 hover:bg-slate-50"
            onClick={async () => {
              await api.auth.logout();
              router.push("/");
            }}
          >
            {t("signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
