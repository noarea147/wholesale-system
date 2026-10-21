"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AuditTable } from "@/components/admin/audit-table";
import { ReasonDialog, type ReasonRequest } from "@/components/admin/reason-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { Card, DescriptionList, PageHeader, Table, Td } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";

export default function AdminBusinessPage() {
  const t = useTranslations("admin");
  const tr = useTranslations("roles");
  const tl = useTranslations("locations");
  const format = useFormatter();
  const describe = useErrorMessage();
  const api = useApi();
  const queryClient = useQueryClient();
  const { id } = useParams<{ id: string }>();
  const business = useQuery({ queryKey: ["admin-business", id], queryFn: () => api.admin.businesses.get(id) });
  const [request, setRequest] = useState<ReasonRequest | null>(null);

  if (business.error) return <Alert tone="error">{describe(business.error)}</Alert>;
  if (!business.data) return <Loading />;
  const b = business.data;
  const active = b.status === "ACTIVE";

  return (
    <div className="space-y-6">
      <PageTitle title={b.name} />
      <Link href="/admin/businesses" className="text-sm text-slate-500 hover:text-slate-800">{t("nav.businesses")}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{b.name} <Badge tone={active ? "success" : "danger"}>{t(`status.${b.status}`)}</Badge></span>}
        description={t("createdOn", { date: format.dateTime(new Date(b.createdAt), { dateStyle: "long" }) })}
        actions={
          <>
            <ButtonLink href={`/dashboard/${b.id}/orders`}>{t("openDashboard")}</ButtonLink>
            {active && <ButtonLink href={`/shops/${b.slug}`} variant="secondary" target="_blank">{t("viewShop")}</ButtonLink>}
            <ButtonLink href={`/admin/orders?businessId=${b.id}`} variant="secondary">{t("nav.orders")}</ButtonLink>
            <Button
              variant={active ? "danger" : "primary"}
              onClick={() =>
                setRequest({
                  title: active ? t("suspendTitle", { name: b.name }) : t("restoreTitle", { name: b.name }),
                  hint: active ? t("suspendBusinessHint") : undefined,
                  confirm: active ? t("suspend") : t("restore"),
                  danger: active,
                  run: (reason) => api.admin.businesses.setStatus(b.id, { status: active ? "SUSPENDED" : "ACTIVE", reason }),
                })
              }
            >
              {active ? t("suspend") : t("restore")}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><p className="text-sm text-slate-500">{t("revenue30")}</p><p className="text-xl font-bold"><Price money={b.last30Days.completedRevenue} /></p><p className="text-xs text-slate-500">{t("orders", { count: b.last30Days.completedOrders })}</p></Card>
        <Card><p className="text-sm text-slate-500">{t("ordersColumn")}</p><p className="text-xl font-bold tabular-nums">{b.counts.orders}</p><p className="text-xs text-slate-500">{t("invoicesCount", { count: b.counts.invoices })}</p></Card>
        <Card><p className="text-sm text-slate-500">{t("products")}</p><p className="text-xl font-bold tabular-nums">{b.counts.products}</p><p className="text-xs text-slate-500">{t("published", { count: b.counts.activeProducts })}</p></Card>
        <Card><p className="text-sm text-slate-500">{t("tradeCustomers")}</p><p className="text-xl font-bold tabular-nums">{b.counts.tradeCustomers}</p></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("members")}>
          <Table head={[t("person"), t("role"), t("account")]}>
            {b.members.map((m) => (
              <tr key={m.userId}>
                <Td><Link href={`/admin/users/${m.userId}`} className="font-medium text-brand-700 hover:underline">{m.fullName}</Link><span className="block text-xs text-slate-500">{m.email}</span></Td>
                <Td>{tr(m.role)}</Td>
                <Td><Badge tone={m.userStatus === "ACTIVE" ? "success" : "danger"}>{t(`status.${m.userStatus}`)}</Badge></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <div className="space-y-6">
          <Card title={t("details")}>
            <DescriptionList
              items={[
                [t("shopAddress"), `/shops/${b.slug}`],
                [t("legalName"), b.legalName ?? "—"],
                [t("taxId"), b.taxId ?? "—"],
                [t("currency"), b.currency],
                [t("timezone"), b.timezone],
              ]}
            />
          </Card>
          <Card title={t("locations")}>
            <ul className="divide-y divide-slate-100 text-sm">
              {b.locations.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><span className="font-medium">{l.name}</span> <span className="text-slate-500">· {l.city} · {tl(`types.${l.type}`)}</span></span>
                  <span className="flex gap-1">
                    {l.sellsOnline && <Badge tone="brand">{tl("sellsOnline")}</Badge>}
                    {l.status !== "ACTIVE" && <Badge>{tl("inactive")}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-lg font-semibold">{t("nav.activity")}</h2>
        <AuditTable filters={{ businessId: b.id }} />
      </section>

      <ReasonDialog
        request={request}
        onClose={() => setRequest(null)}
        onDone={async () => {
          await queryClient.invalidateQueries({ queryKey: ["admin-business", id] });
          await queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
        }}
      />
    </div>
  );
}
