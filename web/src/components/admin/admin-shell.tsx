"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/feedback";
import { TabNav } from "@/components/ui/tabs";
import { useSession } from "@/lib/api/client";

/** The admin area's frame: platform admins only (the API enforces it too), with its sections. */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("admin");
  const { user } = useSession();
  if (user?.platformRole !== "ADMIN") return <Alert tone="error">{t("notAdmin")}</Alert>;
  return (
    <>
      <TabNav
        tabs={[
          { href: "/admin", label: t("nav.overview") },
          { href: "/admin/businesses", label: t("nav.businesses"), prefix: true },
          { href: "/admin/users", label: t("nav.users"), prefix: true },
          { href: "/admin/orders", label: t("nav.orders"), prefix: true },
          { href: "/admin/emails", label: t("nav.emails"), prefix: true },
          { href: "/admin/activity", label: t("nav.activity"), prefix: true },
        ]}
      />
      {children}
    </>
  );
}
