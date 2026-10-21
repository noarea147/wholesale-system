"use client";

import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useBusiness } from "@/components/dashboard/business-context";
import { EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { usePaged } from "@/lib/use-paged";

export default function ActivityPage() {
  const t = useTranslations("activity");
  const format = useFormatter();
  const { business, manage } = useBusiness();
  const members = useQuery({ queryKey: ["members", business.id], queryFn: () => manage.members.list() });
  const log = usePaged(["audit", business.id], (cursor) => manage.auditLog({ cursor, limit: 50 }));
  const who = (id: string | null) => (id ? (members.data?.find((m) => m.userId === id)?.fullName ?? t("formerMember")) : t("system"));
  const details = (data: Record<string, unknown>) =>
    Object.entries(data)
      .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(" · ");
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} />
      {log.isLoading ? <Loading /> : log.items.length === 0 ? <EmptyState title={t("empty")} /> : (
        <Table head={[t("when"), t("who"), t("what"), t("details")]}>
          {log.items.map((e) => (
            <tr key={e.id}>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(e.at), { dateStyle: "short", timeStyle: "short" })}</Td>
              <Td>{who(e.actorUserId)}</Td>
              <Td><code className="text-xs">{e.action}</code></Td>
              <Td className="text-xs text-slate-600">{details(e.data)}</Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={log} />
    </div>
  );
}
