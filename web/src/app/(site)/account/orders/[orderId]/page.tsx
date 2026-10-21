"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { CustomerOrderView } from "@/components/orders/customer-order-view";
import { Button } from "@/components/ui/button";
import { Alert, Loading } from "@/components/ui/feedback";
import { useApi } from "@/lib/api/client";
import { saveFile } from "@/lib/download";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";

export default function MyOrderPage() {
  const t = useTranslations("order");
  const api = useApi();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const { orderId } = useParams<{ orderId: string }>();
  const key = ["my-order", orderId];
  const order = useQuery({
    queryKey: key,
    queryFn: () => api.me.orders.get(orderId),
    refetchInterval: (query) => (query.state.data && ["COMPLETED", "CANCELLED"].includes(query.state.data.status) ? false : 30_000),
  });
  const cancel = useAction(async (reason?: string) => {
    queryClient.setQueryData(key, await api.me.orders.cancel(orderId, reason));
  });
  const invoice = useAction(async () => saveFile(await api.me.orders.invoicePdf(orderId), `invoice-${order.data!.number}.pdf`));
  const creditNote = useAction(async (note: { id: string; number: string }) => saveFile(await api.me.orders.creditNotePdf(orderId, note.id), `${note.number}.pdf`));

  if (order.error) return <Alert tone="error">{describe(order.error)}</Alert>;
  if (!order.data) return <Loading />;
  return (
    <div className="space-y-4">
      {(cancel.error || invoice.error || creditNote.error) && <Alert tone="error">{cancel.error ?? invoice.error ?? creditNote.error}</Alert>}
      <CustomerOrderView
        order={order.data}
        onCancel={cancel.run}
        creditNote={(note) => (
          <Button size="sm" variant="ghost" onClick={() => void creditNote.run(note)}>
            {t("creditNote")}
          </Button>
        )}
        invoice={
          <Button variant="secondary" loading={invoice.pending} onClick={() => void invoice.run()}>
            {t("invoice")}
          </Button>
        }
      />
    </div>
  );
}
