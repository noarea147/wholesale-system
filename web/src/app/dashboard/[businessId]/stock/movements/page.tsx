"use client";

import type { StockMovement } from "@commerce/sdk";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { LocationSelect, useCurrentLocation } from "@/components/dashboard/location-select";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass, compactInputClass } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { Arrow } from "@/components/ui/arrow";

const TYPES: StockMovement["type"][] = ["RECEIPT", "ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "TRANSFER_RETURN", "RESERVATION", "RELEASE", "SALE", "CUSTOMER_RETURN"];

export default function MovementsPage() {
  const t = useTranslations("stock");
  const format = useFormatter();
  const describe = useErrorMessage();
  const { business, manage } = useBusiness();
  const location = useCurrentLocation();
  const [type, setType] = useState<StockMovement["type"] | "">("");
  const locationId = location.current?.id;
  const movements = usePaged(["movements", business.id, locationId, type], (cursor) => manage.stock.movements({ cursor, limit: 50, locationId, ...(type ? { type } : {}) }), {
    enabled: Boolean(locationId),
  });
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

  if (location.loading) return <Loading />;
  return (
    <div>
      <PageTitle title={t("movementsTab")} />
      <PageHeader
        title={t("movementsTab")}
        description={t("movementsHint")}
        actions={
          <>
            <LocationSelect value={location} />
            <select aria-label={t("type")} value={type} onChange={(e) => setType(e.target.value as typeof type)} className={compactInputClass}>
              <option value="">{t("allTypes")}</option>
              {TYPES.map((ty) => <option key={ty} value={ty}>{t(`types.${ty}`)}</option>)}
            </select>
          </>
        }
      />
      {movements.error ? (
        <Alert tone="error">{describe(movements.error)}</Alert>
      ) : movements.isLoading ? (
        <Loading />
      ) : movements.items.length === 0 ? (
        <EmptyState title={t("noMovements")} />
      ) : (
        <Table head={[t("when"), t("product"), t("type"), t("onHand"), t("reserved"), t("why")]}>
          {movements.items.map((m) => (
            <tr key={m.id}>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(m.createdAt), { dateStyle: "short", timeStyle: "short" })}</Td>
              <Td>
                {m.variant.productName} <span className="text-slate-500">— {m.variant.name}</span>
                <span className="block text-xs text-slate-400">{m.variant.sku}</span>
              </Td>
              <Td>{t(`types.${m.type}`)}</Td>
              <Td className="tabular-nums whitespace-nowrap">{m.onHandDelta !== 0 ? <>{signed(m.onHandDelta)} <Arrow /> <b>{m.onHandAfter}</b></> : <span className="text-slate-400">{m.onHandAfter}</span>}</Td>
              <Td className="tabular-nums whitespace-nowrap text-slate-500">{m.reservedDelta !== 0 ? <>{signed(m.reservedDelta)} <Arrow /> {m.reservedAfter}</> : m.reservedAfter}</Td>
              <Td className="text-slate-600">{m.reason ?? (m.reference ? `${m.reference.type}` : "")}</Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={movements} />
    </div>
  );
}
