"use client";

import type { StockLine } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { LocationSelect, useCurrentLocation } from "@/components/dashboard/location-select";
import { LinesEditor, useLines } from "@/components/dashboard/variant-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass, SelectField, TextField } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

const REASONS = ["STOCK_COUNT", "DAMAGED", "LOST", "FOUND", "OTHER"] as const;

export default function StockPage() {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const { business, manage, can } = useBusiness();
  const location = useCurrentLocation();
  const [q, setQ] = useState("");
  const locationId = location.current?.id;
  const stock = usePaged(["stock", business.id, locationId, q], (cursor) => manage.stock.atLocation(locationId!, { cursor, limit: 50, ...(q.trim() ? { q: q.trim() } : {}) }), {
    enabled: Boolean(locationId),
  });
  const lowStock = useQuery({ queryKey: ["stock", business.id, "low", locationId], queryFn: () => manage.reports.lowStock(locationId), enabled: Boolean(locationId) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["stock", business.id] });

  const [receiving, setReceiving] = useState(false);
  const lines = useLines();
  const [receipt, setReceipt] = useState({ reference: "", note: "" });
  const receive = useAction(async () => {
    await manage.stock.receive(locationId!, { lines: lines.payload(), ...(receipt.reference ? { reference: receipt.reference } : {}), ...(receipt.note ? { note: receipt.note } : {}) });
    lines.clear();
    setReceipt({ reference: "", note: "" });
    setReceiving(false);
    await refresh();
  });

  const [counting, setCounting] = useState<StockLine | null>(null);
  const [count, setCount] = useState({ quantity: "", reason: "STOCK_COUNT" as (typeof REASONS)[number], note: "" });
  const adjust = useAction(async () => {
    await manage.stock.adjust(locationId!, { reason: count.reason, lines: [{ variantId: counting!.variant.id, countedQuantity: Number(count.quantity) }], ...(count.note ? { note: count.note } : {}) });
    setCounting(null);
    await refresh();
  });

  if (location.loading) return <Loading />;
  if (!location.current) return <EmptyState title={t("noLocations")} />;
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            <LocationSelect value={location} />
            <Button onClick={() => setReceiving(true)}>{t("receive")}</Button>
          </>
        }
      />
      {(lowStock.data?.length ?? 0) > 0 && (
        <div className="mb-4">
          <Alert tone="warning" title={t("lowStockTitle", { count: lowStock.data!.length })}>
            <ul className="mt-1 space-y-0.5">
              {lowStock.data!.slice(0, 10).map((item) => (
                <li key={item.variantId}>{t("lowStockLine", { item: `${item.productName} — ${item.variantName}`, available: item.available, level: item.reorderLevel })}</li>
              ))}
            </ul>
          </Alert>
        </div>
      )}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={tc("search")} className={`${inputClass} mb-4`} />
      {stock.error ? (
        <Alert tone="error">{describe(stock.error)}</Alert>
      ) : stock.isLoading ? (
        <Loading />
      ) : stock.items.length === 0 ? (
        <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState>
      ) : (
        <Table head={[t("product"), t("sku"), t("onHand"), t("reserved"), t("available"), ""]}>
          {stock.items.map((line) => (
            <tr key={line.variant.id}>
              <Td>
                <span className="font-medium">{line.product.name}</span> <span className="text-slate-500">— {line.variant.name}</span>
              </Td>
              <Td className="text-slate-600">{line.variant.sku}</Td>
              <Td className="tabular-nums">{line.onHand}</Td>
              <Td className="tabular-nums text-slate-500">{line.reserved}</Td>
              <Td className={`tabular-nums font-semibold ${line.available <= 0 ? "text-red-600" : ""}`}>{line.available}</Td>
              <Td>
                {can("MANAGER") && (
                  <Button size="sm" variant="ghost" onClick={() => { setCount({ quantity: String(line.onHand), reason: "STOCK_COUNT", note: "" }); setCounting(line); }}>
                    {t("count")}
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={stock} />

      <Dialog
        open={receiving}
        onClose={() => setReceiving(false)}
        title={t("receiveAt", { location: location.current.name })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReceiving(false)}>{tc("cancel")}</Button>
            <Button disabled={!lines.valid()} loading={receive.pending} onClick={() => void receive.run()}>{t("receive")}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("receiveHint")}</p>
          {receive.error && <Alert tone="error">{receive.error}</Alert>}
          <LinesEditor lines={lines} />
          <TextField label={`${t("reference")} (${tc("optional")})`} placeholder="PO-1042" value={receipt.reference} onChange={(e) => setReceipt({ ...receipt, reference: e.target.value })} />
          <TextField label={`${t("note")} (${tc("optional")})`} value={receipt.note} onChange={(e) => setReceipt({ ...receipt, note: e.target.value })} />
        </div>
      </Dialog>

      <Dialog
        open={counting !== null}
        onClose={() => setCounting(null)}
        title={counting ? t("countTitle", { item: `${counting.product.name} — ${counting.variant.name}` }) : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCounting(null)}>{tc("cancel")}</Button>
            <Button disabled={!/^\d+$/.test(count.quantity)} loading={adjust.pending} onClick={() => void adjust.run()}>{tc("save")}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("countHint", { onHand: counting?.onHand ?? 0, reserved: counting?.reserved ?? 0 })}</p>
          {adjust.error && <Alert tone="error">{adjust.error}</Alert>}
          <TextField label={t("counted")} type="number" min={0} inputMode="numeric" value={count.quantity} onChange={(e) => setCount({ ...count, quantity: e.target.value })} />
          <SelectField label={t("reason")} value={count.reason} onChange={(e) => setCount({ ...count, reason: e.target.value as (typeof REASONS)[number] })}>
            {REASONS.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
          </SelectField>
          <TextField label={`${t("note")} (${tc("optional")})`} value={count.note} onChange={(e) => setCount({ ...count, note: e.target.value })} />
        </div>
      </Dialog>
    </div>
  );
}
