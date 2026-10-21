"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { useApi } from "@/lib/api/client";
import { notificationHref } from "@/lib/notifications";
import { usePaged } from "@/lib/use-paged";
import { PageTitle } from "@/components/ui/page-title";
import { RelativeTime } from "@/components/ui/relative-time";

export default function NotificationsPage() {
  const t = useTranslations("account");
  const api = useApi();
  const queryClient = useQueryClient();
  const list = usePaged(["notifications"], (cursor) => api.me.notifications.list({ cursor, limit: 30 }));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });

  return (
    <div>
      <PageTitle title={t("notificationsTab")} />
      <PageHeader
        title={t("notificationsTab")}
        actions={
          (list.first?.unread ?? 0) > 0 && (
            <Button variant="secondary" size="sm" onClick={async () => { await api.me.notifications.markAllRead(); await refresh(); }}>
              {t("markAllRead")}
            </Button>
          )
        }
      />
      {list.isLoading ? (
        <Loading />
      ) : list.items.length === 0 ? (
        <EmptyState title={t("noNotifications")} />
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {list.items.map((n) => {
            const href = notificationHref(n);
            const body = (
              <div className={`p-4 ${n.read ? "" : "bg-brand-50/60"}`}>
                <p className="font-medium">{n.title}</p>
                <p className="text-sm text-slate-600">{n.body}</p>
                <p className="mt-1 text-xs text-slate-400"><RelativeTime date={n.createdAt} /></p>
              </div>
            );
            return (
              <li key={n.id} onClick={() => !n.read && void api.me.notifications.markRead(n.id).then(refresh)}>
                {href ? <Link href={href} className="block hover:bg-slate-50">{body}</Link> : body}
              </li>
            );
          })}
        </ul>
      )}
      <LoadMore query={list} />
    </div>
  );
}
