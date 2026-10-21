"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useShop } from "@/components/shop/shop-context";
import { PageTitle } from "@/components/ui/page-title";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { useApi, useSession } from "@/lib/api/client";
import { withNext } from "@/lib/navigation";
import { useAction } from "@/lib/use-action";

export default function TradeApplicationPage() {
  const t = useTranslations("trade");
  const tc = useTranslations("common");
  const format = useFormatter();
  const shop = useShop();
  const api = useApi();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { status, user } = useSession();
  const mine = useQuery({ queryKey: ["my-trade-applications"], queryFn: () => api.me.tradeApplications.list(), enabled: status === "signedIn" });
  const [form, setForm] = useState({ companyName: "", phone: "", taxId: "", message: "" });
  const apply = useAction(() =>
    api.shop(shop.slug).applyForTrade({
      companyName: form.companyName,
      phone: form.phone,
      ...(form.taxId.trim() ? { taxId: form.taxId.trim() } : {}),
      ...(form.message.trim() ? { message: form.message.trim() } : {}),
    }),
  );

  const header = (
    <>
      <PageTitle title={t("title", { shop: shop.name })} />
      <PageHeader title={t("title", { shop: shop.name })} description={t("subtitle")} />
    </>
  );
  if (status === "loading") return <Loading />;
  if (status === "signedOut") {
    return (
      <div className="mx-auto max-w-2xl">
        {header}
        <Card>
          <p className="text-sm text-slate-600">{t("signInFirst")}</p>
          <div className="mt-4 flex gap-2">
            <ButtonLink href={withNext("/login", pathname)} variant="secondary">{t("signIn")}</ButtonLink>
            <ButtonLink href={withNext("/register", pathname)}>{t("register")}</ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  const here = (mine.data ?? []).filter((a) => a.shop.slug === shop.slug);
  const open = here.find((a) => a.status === "PENDING" || a.status === "APPROVED");
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {header}
      {here.length > 0 && (
        <Card title={t("yourApplications")}>
          <ul className="space-y-3 text-sm">
            {here.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {a.companyName} · {format.dateTime(new Date(a.createdAt), { dateStyle: "medium" })}
                  {a.decisionNote && <span className="block text-slate-500">{a.decisionNote}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={a.status === "APPROVED" ? "success" : a.status === "PENDING" ? "warning" : "neutral"}>{t(`status.${a.status}`)}</Badge>
                  {a.status === "PENDING" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await api.me.tradeApplications.withdraw(a.id);
                        await queryClient.invalidateQueries({ queryKey: ["my-trade-applications"] });
                      }}
                    >
                      {t("withdraw")}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {!user?.emailVerified && <Alert tone="warning">{t("verifyFirst")}</Alert>}
      {!open && user?.emailVerified && (
        <Card title={t("formTitle")}>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if ((await apply.run()).ok) await queryClient.invalidateQueries({ queryKey: ["my-trade-applications"] });
            }}
          >
            {apply.error && <Alert tone="error">{apply.error}</Alert>}
            <TextField label={t("companyName")} required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} error={apply.fields.companyName} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={tc("phone")} type="tel" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} error={apply.fields.phone} />
              <TextField label={`${t("taxId")} (${tc("optional")})`} value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} error={apply.fields.taxId} />
            </div>
            <TextArea label={`${t("message")} (${tc("optional")})`} maxLength={1000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
            <Button type="submit" loading={apply.pending}>{t("submit")}</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
