"use client";

import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";
import { RequireSession } from "@/components/auth/require-session";
import { TabNav } from "@/components/ui/tabs";

export default function AccountLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("account");
  return (
    <Suspense>
      <RequireSession>
        <TabNav
          tabs={[
            { href: "/account", label: t("profileTab") },
            { href: "/account/orders", label: t("ordersTab") },
            { href: "/account/addresses", label: t("addressesTab") },
            { href: "/account/notifications", label: t("notificationsTab") },
            { href: "/account/referrals", label: t("referralsTab") },
            { href: "/account/applications", label: t("applicationsTab") },
          ]}
        />
        {children}
      </RequireSession>
    </Suspense>
  );
}
