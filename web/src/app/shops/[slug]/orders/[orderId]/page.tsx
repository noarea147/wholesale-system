"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CustomerOrderView } from "@/components/orders/customer-order-view";
import { useGuestOrders, useShop } from "@/components/shop/shop-context";
import { buttonClass } from "@/components/ui/button";
import { Alert, Loading } from "@/components/ui/feedback";
import { useApi, useSession } from "@/lib/api/client";
import { saveFile } from "@/lib/download";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";

function GuestOrder() {
  const t = useTranslations("order");
  const api = useApi();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const { slug } = useShop();
  const { orderId } = useParams<{ orderId: string }>();
  const params = useSearchParams();
  const [saved] = useGuestOrders();
  const { status } = useSession();
  const token = params.get("token") ?? saved.find((o) => o.id === orderId)?.accessToken ?? null;

  // With the order's token (guests, email links); otherwise as the signed-in customer.
  const key = ["shop-order", slug, orderId, token];
  const order = useQuery({
    queryKey: key,
    queryFn: () => (token ? api.shop(slug).order(orderId, token).get() : api.me.orders.get(orderId)),
    enabled: Boolean(token) || status === "signedIn",
    refetchInterval: (query) => (query.state.data && ["COMPLETED", "CANCELLED"].includes(query.state.data.status) ? false : 30_000),
  });
  const cancel = useAction(async (reason?: string) => {
    const updated = token ? await api.shop(slug).order(orderId, token).cancel(reason) : await api.me.orders.cancel(orderId, reason);
    queryClient.setQueryData(key, updated);
    return updated;
  });

  if (!token && status === "signedOut") return <Alert tone="warning">{t("needLink")}</Alert>;
  if (order.error) return <Alert tone="error">{describe(order.error)}</Alert>;
  if (!order.data) return <Loading />;

  const invoice = token ? (
    <a className={buttonClass("secondary")} href={api.shop(slug).order(orderId, token).invoiceUrl()}>
      {t("invoice")}
    </a>
  ) : (
    <button
      type="button"
      className={buttonClass("secondary")}
      onClick={async () => {
        saveFile(await api.me.orders.invoicePdf(orderId), `invoice-${order.data!.number}.pdf`);
      }}
    >
      {t("invoice")}
    </button>
  );
  return (
    <div className="mx-auto max-w-4xl">
      {cancel.error && <div className="mb-4"><Alert tone="error">{cancel.error}</Alert></div>}
      <CustomerOrderView
        order={order.data}
        placed={params.get("placed") === "1"}
        invoice={invoice}
        onCancel={cancel.run}
        creditNote={(note) =>
          token ? (
            <a className={buttonClass("ghost", "sm")} href={api.shop(slug).order(orderId, token).creditNoteUrl(note.id)}>{t("creditNote")}</a>
          ) : (
            <button type="button" className={buttonClass("ghost", "sm")} onClick={async () => saveFile(await api.me.orders.creditNotePdf(orderId, note.id), `${note.number}.pdf`)}>
              {t("creditNote")}
            </button>
          )
        }
      />
    </div>
  );
}

export default function GuestOrderPage() {
  return (
    <Suspense>
      <GuestOrder />
    </Suspense>
  );
}
