"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useShop } from "@/components/shop/shop-context";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useApi, useSession } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";

/** A message to the shop; the team replies by email. */
export default function ContactPage() {
  const t = useTranslations("contact");
  const shop = useShop();
  const api = useApi();
  const { user } = useSession();
  const [form, setForm] = useState({ name: user?.fullName ?? "", email: user?.email ?? "", phone: "", orderNumber: "", message: "" });
  const [sent, setSent] = useState(false);
  // The session may finish loading after the first render: fill in what the person left empty.
  useEffect(() => {
    if (user) setForm((f) => ({ ...f, name: f.name || user.fullName, email: f.email || user.email }));
  }, [user]);
  const send = useAction(() =>
    api.shop(shop.slug).contact({
      name: form.name.trim(),
      email: form.email.trim(),
      message: form.message.trim(),
      ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      ...(/^\d+$/.test(form.orderNumber.trim()) ? { orderNumber: Number(form.orderNumber.trim()) } : {}),
    }),
  );
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title={t("title", { shop: shop.name })} />
      <PageHeader title={t("title", { shop: shop.name })} description={t("subtitle")} />
      {sent ? (
        <Alert tone="success" title={t("sentTitle")}>{t("sent", { email: form.email })}</Alert>
      ) : (
        <Card>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if ((await send.run()).ok) setSent(true);
            }}
          >
            {send.error && <Alert tone="error">{send.error}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("name")} required maxLength={120} autoComplete="name" value={form.name} onChange={set("name")} error={send.fields.name} />
              <TextField label={t("email")} type="email" required autoComplete="email" value={form.email} onChange={set("email")} error={send.fields.email} hint={t("emailHint")} />
              <TextField label={t("phone")} type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} error={send.fields.phone} />
              <TextField label={t("orderNumber")} inputMode="numeric" value={form.orderNumber} onChange={set("orderNumber")} error={send.fields.orderNumber} />
            </div>
            <TextArea label={t("message")} required minLength={10} maxLength={3000} value={form.message} onChange={set("message")} error={send.fields.message} />
            <Button type="submit" loading={send.pending}>{t("send")}</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
