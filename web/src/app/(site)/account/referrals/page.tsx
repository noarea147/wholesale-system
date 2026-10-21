"use client";

import type { MyReferral } from "@commerce/sdk";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { useApi } from "@/lib/api/client";
import { formatPercent } from "@/lib/money";
import { usePaged } from "@/lib/use-paged";
import { PageTitle } from "@/components/ui/page-title";

function Entries({ referral }: { referral: MyReferral }) {
  const t = useTranslations("account");
  const format = useFormatter();
  const api = useApi();
  const entries = usePaged(["my-referral-entries", referral.id], (cursor) => api.me.referrals.entries(referral.id, { cursor }));
  if (entries.isLoading) return <Loading />;
  if (entries.items.length === 0) return <p className="text-sm text-slate-500">{t("noCommission")}</p>;
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm">
        {entries.items.map((e) => (
          <li key={e.id} className="flex justify-between gap-3 py-2">
            <span>
              {e.type === "EARNED" ? t("earnedEntry") : t("payoutEntry")}
              {e.note && <span className="text-slate-500"> · {e.note}</span>}
              <span className="block text-xs text-slate-400">{format.dateTime(new Date(e.at), { dateStyle: "medium" })}</span>
            </span>
            <Price money={e.amount} className={e.type === "PAYOUT" ? "text-slate-500" : "text-emerald-700"} />
          </li>
        ))}
      </ul>
      <LoadMore query={entries} />
    </>
  );
}

export default function MyReferralsPage() {
  const t = useTranslations("account");
  const tc = useTranslations("common");
  const locale = useLocale();
  const api = useApi();
  const referrals = useQuery({ queryKey: ["my-referrals"], queryFn: () => api.me.referrals.list() });
  const [copied, setCopied] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <PageTitle title={t("referralsTab")} />
      <PageHeader title={t("referralsTab")} description={t("referralsHint")} />
      {referrals.isLoading ? (
        <Loading />
      ) : (referrals.data ?? []).length === 0 ? (
        <EmptyState title={t("noReferrals")}>{t("noReferralsHint")}</EmptyState>
      ) : (
        referrals.data!.map((r) => (
          <Card
            key={r.id}
            title={
              <span className="flex items-center gap-2">
                {r.shop.name} · <code className="rounded bg-slate-100 px-1.5">{r.code}</code>
                {r.status === "DISABLED" && <Badge>{t("disabled")}</Badge>}
              </span>
            }
            actions={
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard.writeText(r.shareUrl);
                  setCopied(r.id);
                }}
              >
                {copied === r.id ? tc("copied") : t("copyLink")}
              </Button>
            }
          >
            <div className="mb-4 grid grid-cols-3 gap-3 text-sm">
              <div><p className="text-slate-500">{t("commission")}</p><p className="font-semibold">{formatPercent(r.commissionBps, locale)}</p></div>
              <div><p className="text-slate-500">{t("earned")}</p><Price money={r.earned} className="font-semibold" /></div>
              <div><p className="text-slate-500">{t("toBePaid")}</p><Price money={r.balance} className="font-semibold" /></div>
            </div>
            <Entries referral={r} />
          </Card>
        ))
      )}
    </div>
  );
}
