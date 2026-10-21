"use client";

import type { AdminAuditQuery } from "@commerce/sdk";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { EmptyState, Loading } from "@/components/ui/feedback";
import { Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { useApi } from "@/lib/api/client";
import { usePaged } from "@/lib/use-paged";

type Filters = Omit<AdminAuditQuery, "cursor" | "limit">;

/** Who did what, newest first; actors and targets link to their admin pages. */
export function AuditTable({ filters }: { filters: Filters }) {
  const t = useTranslations("admin");
  const format = useFormatter();
  const api = useApi();
  const log = usePaged(["admin-audit", filters], (cursor) => api.admin.auditLog({ cursor, limit: 50, ...filters }));
  if (log.isLoading) return <Loading />;
  if (log.items.length === 0) return <EmptyState title={t("noActivity")} />;
  const targetHref = (type: string, id: string | null) =>
    !id ? null : type === "user" ? `/admin/users/${id}` : type === "business" ? `/admin/businesses/${id}` : type === "order" ? `/admin/orders/${id}` : null;
  return (
    <>
      <Table head={[t("when"), t("action"), t("actor"), t("target"), t("details")]}>
        {log.items.map((e) => {
          const target = targetHref(e.target.type, e.target.id);
          return (
            <tr key={e.id}>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(e.at), { dateStyle: "short", timeStyle: "short" })}</Td>
              <Td><code className="text-xs">{e.action}</code></Td>
              <Td className="text-xs">{e.actorUserId ? <Link href={`/admin/users/${e.actorUserId}`} className="text-brand-600 hover:underline">{t("viewPerson")}</Link> : t("system")}</Td>
              <Td className="text-xs">{target ? <Link href={target} className="text-brand-600 hover:underline">{e.target.type}</Link> : e.target.type}</Td>
              <Td className="max-w-md text-xs break-words text-slate-600">
                {Object.entries(e.data)
                  .filter(([, v]) => v !== null && typeof v !== "object")
                  .map(([k, v]) => `${k}: ${String(v)}`)
                  .join(" · ")}
              </Td>
            </tr>
          );
        })}
      </Table>
      <LoadMore query={log} />
    </>
  );
}
