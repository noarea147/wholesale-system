"use client";

import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { TabNav } from "@/components/ui/tabs";

export default function StockLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("stock");
  const { base } = useBusiness();
  return (
    <>
      <TabNav
        tabs={[
          { href: `${base}/stock`, label: t("onHandTab") },
          { href: `${base}/stock/movements`, label: t("movementsTab") },
          { href: `${base}/stock/transfers`, label: t("transfersTab") },
        ]}
      />
      <Suspense>{children}</Suspense>
    </>
  );
}
