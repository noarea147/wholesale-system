"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useBusiness, type Role } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { inputClass, compactInputClass, SelectField, TextField } from "@/components/ui/form";
import { Card, PageHeader, Table, Td } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useSession } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";

export default function TeamPage() {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const tr = useTranslations("roles");
  const format = useFormatter();
  const router = useRouter();
  const { user } = useSession();
  const { business, manage, can } = useBusiness();
  const queryClient = useQueryClient();
  const members = useQuery({ queryKey: ["members", business.id], queryFn: () => manage.members.list() });
  const invitations = useQuery({ queryKey: ["invitations", business.id], queryFn: () => manage.invitations.list(), enabled: can("MANAGER") });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["members", business.id] }), queryClient.invalidateQueries({ queryKey: ["invitations", business.id] })]);

  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState({ email: "", role: "STAFF" as Role });
  const invite = useAction(async () => {
    await manage.invitations.send(form);
    setInviting(false);
    setForm({ email: "", role: "STAFF" });
    await refresh();
  });
  const changeRole = useAction(async (userId: string, role: Role) => {
    await manage.members.changeRole(userId, role);
    await refresh();
  });
  const remove = useAction(async (userId: string) => {
    await manage.members.remove(userId);
    if (userId === user?.id) router.push("/dashboard");
    else await refresh();
  });
  const revoke = useAction(async (id: string) => {
    await manage.invitations.revoke(id);
    await refresh();
  });
  const error = invite.error ?? changeRole.error ?? remove.error ?? revoke.error;
  const roles: Role[] = can("OWNER") ? ["OWNER", "MANAGER", "STAFF"] : ["MANAGER", "STAFF"];

  return (
    <div className="space-y-6">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={can("MANAGER") && <Button onClick={() => setInviting(true)}>{t("invite")}</Button>} />
      {error && <Alert tone="error">{error}</Alert>}
      {members.isLoading ? <Loading /> : (
        <Table head={[tc("name"), tc("email"), t("role"), t("since"), ""]}>
          {(members.data ?? []).map((m) => (
            <tr key={m.userId}>
              <Td className="font-medium">{m.fullName}{m.userId === user?.id && <span className="ms-2 text-xs text-slate-400">({t("you")})</span>}</Td>
              <Td className="text-slate-600">{m.email}</Td>
              <Td>
                {can("OWNER") && m.userId !== user?.id ? (
                  <select aria-label={t("role")} value={m.role} onChange={(e) => void changeRole.run(m.userId, e.target.value as Role)} className={compactInputClass}>
                    {(["OWNER", "MANAGER", "STAFF"] as const).map((r) => <option key={r} value={r}>{tr(r)}</option>)}
                  </select>
                ) : (
                  <Badge>{tr(m.role)}</Badge>
                )}
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(m.joinedAt), { dateStyle: "medium" })}</Td>
              <Td>
                {(m.userId === user?.id || (can("MANAGER") && m.role === "STAFF") || can("OWNER")) && (
                  <Button size="sm" variant="ghost" onClick={() => confirm(m.userId === user?.id ? t("leaveConfirm") : t("removeConfirm", { name: m.fullName })) && void remove.run(m.userId)}>
                    {m.userId === user?.id ? t("leave") : t("remove")}
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {can("MANAGER") && (invitations.data ?? []).length > 0 && (
        <Card title={t("pending")}>
          <ul className="divide-y divide-slate-100 text-sm">
            {invitations.data!.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>{i.email} · {tr(i.role)} <span className="text-slate-400">· {t("expires", { date: format.dateTime(new Date(i.expiresAt), { dateStyle: "medium" }) })}</span></span>
                <Button size="sm" variant="ghost" onClick={() => void revoke.run(i.id)}>{t("revoke")}</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={t("rolesTitle")}>
        <ul className="space-y-2 text-sm text-slate-600">
          <li><b>{tr("OWNER")}</b> — {t("ownerHint")}</li>
          <li><b>{tr("MANAGER")}</b> — {t("managerHint")}</li>
          <li><b>{tr("STAFF")}</b> — {t("staffHint")}</li>
        </ul>
      </Card>
      <Dialog open={inviting} onClose={() => setInviting(false)} title={t("invite")} footer={<><Button variant="ghost" onClick={() => setInviting(false)}>{tc("cancel")}</Button><Button loading={invite.pending} onClick={() => void invite.run()}>{t("send")}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("inviteHint")}</p>
          {invite.error && <Alert tone="error">{invite.error}</Alert>}
          <TextField label={tc("email")} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={invite.fields.email} />
          <SelectField label={t("role")} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {roles.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
          </SelectField>
        </div>
      </Dialog>
    </div>
  );
}
