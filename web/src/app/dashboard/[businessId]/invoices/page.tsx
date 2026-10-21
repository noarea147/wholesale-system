"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { saveFile } from "@/lib/download";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

export default function InvoicesPage() {
  const t = useTranslations("invoices");
  const format = useFormatter();
  const { business, manage, base } = useBusiness();
  const invoices = usePaged(["invoices", business.id], (cursor) => manage.invoices.list({ cursor, limit: 50 }));
  const creditNotes = usePaged(["credit-notes", business.id], (cursor) => manage.creditNotes.list({ cursor, limit: 50 }));
  const download = useAction(async (id: string, number: string) => saveFile(await manage.invoices.pdf(id), `${number}.pdf`));
  const downloadNote = useAction(async (id: string, number: string) => saveFile(await manage.creditNotes.pdf(id), `${number}.pdf`));
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} />
      {(download.error ?? downloadNote.error) && <div className="mb-4"><Alert tone="error">{download.error ?? downloadNote.error}</Alert></div>}
      {invoices.isLoading ? <Loading /> : invoices.items.length === 0 ? <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState> : (
        <Table head={[t("number"), t("date"), t("order"), t("buyer"), t("vat"), t("total"), ""]}>
          {invoices.items.map((inv) => (
            <tr key={inv.id}>
              <Td className="font-medium">{inv.number}</Td>
              <Td className="whitespace-nowrap">{format.dateTime(new Date(inv.issuedAt), { dateStyle: "medium" })}</Td>
              <Td><a href={`${base}/orders/${inv.orderId}`} className="text-brand-600 hover:underline">#{inv.orderNumber}</a></Td>
              <Td>{inv.buyer.legalName ?? inv.buyer.name}</Td>
              <Td><Price money={inv.totalVat} /></Td>
              <Td><Price money={inv.totalInclVat} className="font-medium" /></Td>
              <Td><Button size="sm" variant="ghost" onClick={() => void download.run(inv.id, inv.number)}>PDF</Button></Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={invoices} />

      {creditNotes.items.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-1 text-lg font-semibold">{t("creditNotes")}</h2>
          <p className="mb-4 text-sm text-slate-500">{t("creditNotesHint")}</p>
          <Table head={[t("number"), t("date"), t("order"), t("reason"), t("total"), ""]}>
            {creditNotes.items.map((note) => (
              <tr key={note.id}>
                <Td className="font-medium">{note.number}</Td>
                <Td className="whitespace-nowrap">{format.dateTime(new Date(note.issuedAt), { dateStyle: "medium" })}</Td>
                <Td><a href={`${base}/orders/${note.orderId}`} className="text-brand-600 hover:underline">{t("viewOrder")}</a></Td>
                <Td>{note.reason}</Td>
                <Td className="whitespace-nowrap">−<Price money={note.totalInclVat} className="font-medium" /></Td>
                <Td><Button size="sm" variant="ghost" onClick={() => void downloadNote.run(note.id, note.number)}>PDF</Button></Td>
              </tr>
            ))}
          </Table>
          <LoadMore query={creditNotes} />
        </section>
      )}
    </div>
  );
}
