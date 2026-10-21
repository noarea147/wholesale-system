"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AuditTable } from "@/components/admin/audit-table";
import { ReasonDialog, type ReasonRequest } from "@/components/admin/reason-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Card, DescriptionList, PageHeader, Table, Td } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useApi, useSession } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";

export default function AdminUserPage() {
  const t = useTranslations("admin");
  const tr = useTranslations("roles");
  const tc = useTranslations("common");
  const format = useFormatter();
  const describe = useErrorMessage();
  const api = useApi();
  const queryClient = useQueryClient();
  const { user: me } = useSession();
  const { id } = useParams<{ id: string }>();
  const person = useQuery({ queryKey: ["admin-user", id], queryFn: () => api.admin.users.get(id) });
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (person.error) return <Alert tone="error">{describe(person.error)}</Alert>;
  if (!person.data) return <Loading />;
  const u = person.data;
  const self = u.id === me?.id;
  const deleted = u.status === "DELETED";
  const active = u.status === "ACTIVE";
  const ask = (request: ReasonRequest, message: string) => setRequest({ ...request, run: async (reason) => { await request.run(reason); setDone(message); } });

  return (
    <div className="space-y-6">
      <PageTitle title={u.fullName} />
      <Link href="/admin/users" className="text-sm text-slate-500 hover:text-slate-800">{t("nav.users")}</Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {u.fullName}
            <Badge tone={active ? "success" : "danger"}>{t(`status.${u.status}`)}</Badge>
            {u.platformRole === "ADMIN" && <Badge tone="brand">{t("adminBadge")}</Badge>}
          </span>
        }
        description={u.email}
        actions={
          !deleted && !self && (
            <>
              {active && (
                <Button variant="secondary" onClick={() => ask({ title: t("signOutTitle"), hint: t("signOutHint"), confirm: t("signOut"), run: (reason) => api.admin.users.signOutEverywhere(u.id, reason) }, t("signedOutDone"))}>
                  {t("signOut")}
                </Button>
              )}
              {!u.emailVerified && (
                <Button variant="secondary" onClick={() => ask({ title: t("verifyTitle"), hint: t("verifyHint"), confirm: t("verify"), run: (reason) => api.admin.users.verifyEmail(u.id, reason) }, t("verifiedDone"))}>
                  {t("verify")}
                </Button>
              )}
              {active && (
                <Button variant="secondary" onClick={() => ask({ title: t("resetTitle"), hint: t("resetHint", { email: u.email }), confirm: t("sendReset"), run: (reason) => api.admin.users.sendPasswordReset(u.id, reason) }, t("resetDone", { email: u.email }))}>
                  {t("sendReset")}
                </Button>
              )}
              {active && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    u.platformRole === "ADMIN"
                      ? ask({ title: t("revokeAdminTitle", { name: u.fullName }), hint: t("revokeAdminHint"), confirm: t("revokeAdmin"), danger: true, run: (reason) => api.admin.users.setPlatformRole(u.id, { platformRole: "USER", reason }) }, t("revokedDone"))
                      : ask({ title: t("grantAdminTitle", { name: u.fullName }), hint: t("grantAdminHint"), confirm: t("grantAdmin"), danger: true, run: (reason) => api.admin.users.setPlatformRole(u.id, { platformRole: "ADMIN", reason }) }, t("grantedDone"))
                  }
                >
                  {u.platformRole === "ADMIN" ? t("revokeAdmin") : t("grantAdmin")}
                </Button>
              )}
              {u.platformRole !== "ADMIN" && (
                <Button
                  variant={active ? "danger" : "primary"}
                  onClick={() =>
                    ask(
                      {
                        title: active ? t("suspendTitle", { name: u.fullName }) : t("restoreTitle", { name: u.fullName }),
                        hint: active ? t("suspendUserHint") : undefined,
                        confirm: active ? t("suspend") : t("restore"),
                        danger: active,
                        run: (reason) => api.admin.users.setStatus(u.id, { status: active ? "SUSPENDED" : "ACTIVE", reason }),
                      },
                      active ? t("suspendedDone") : t("restoredDone"),
                    )
                  }
                >
                  {active ? t("suspend") : t("restore")}
                </Button>
              )}
            </>
          )
        }
      />
      {done && <Alert tone="success">{done}</Alert>}
      {self && <Alert tone="info">{t("thisIsYou")}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("details")}>
          <DescriptionList
            items={[
              [tc("email"), <span key="e">{u.email} {u.emailVerified ? <Badge tone="success">{t("verified")}</Badge> : <Badge tone="warning">{t("unverified")}</Badge>}</span>],
              [tc("phone"), u.phone ?? "—"],
              [t("language"), u.locale],
              [t("created"), format.dateTime(new Date(u.createdAt), { dateStyle: "long" })],
              [t("ordersColumn"), <Link key="o" href={`/admin/orders?q=${encodeURIComponent(u.fullName)}`} className="text-brand-600 hover:underline">{u.orders}</Link>],
            ]}
          />
        </Card>
        <Card title={t("businessesColumn")}>
          {u.memberships.length === 0 ? (
            <p className="text-sm text-slate-500">{t("noBusinesses")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {u.memberships.map((m) => (
                <li key={m.business.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/admin/businesses/${m.business.id}`} className="font-medium text-brand-700 hover:underline">{m.business.name}</Link>
                  <span className="flex items-center gap-2">{tr(m.role)} {m.business.status !== "ACTIVE" && <Badge tone="danger">{t(`status.${m.business.status}`)}</Badge>}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={t("sessions")}>
        {u.activeSessions.length === 0 ? (
          <EmptyState title={t("noSessions")} />
        ) : (
          <Table head={[t("signedInAt"), t("device"), "IP", t("expires")]}>
            {u.activeSessions.map((s, i) => (
              <tr key={i}>
                <Td className="whitespace-nowrap">{format.dateTime(new Date(s.signedInAt), { dateStyle: "short", timeStyle: "short" })}</Td>
                <Td className="max-w-xs truncate text-xs text-slate-600">{s.device ?? "—"}</Td>
                <Td className="text-xs">{s.ip ?? "—"}</Td>
                <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(s.expiresAt), { dateStyle: "short" })}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <section className="space-y-6">
        <div>
          <h2 className="mb-3 text-lg font-semibold">{t("aboutThisPerson")}</h2>
          <AuditTable filters={{ targetId: u.id }} />
        </div>
        <div>
          <h2 className="mb-3 text-lg font-semibold">{t("byThisPerson")}</h2>
          <AuditTable filters={{ actorUserId: u.id }} />
        </div>
      </section>
      {!deleted && <ButtonLink href={`/admin/activity?actorUserId=${u.id}`} variant="ghost">{t("allActivity")}</ButtonLink>}

      <ReasonDialog
        request={request}
        onClose={() => setRequest(null)}
        onDone={async () => {
          await queryClient.invalidateQueries({ queryKey: ["admin-user", id] });
          await queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
        }}
      />
    </div>
  );
}
