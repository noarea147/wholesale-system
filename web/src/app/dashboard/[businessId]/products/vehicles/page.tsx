"use client";

import type { FitmentImportResult } from "@commerce/sdk";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { CsvImportDialog } from "@/components/dashboard/csv-import-dialog";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { saveFile } from "@/lib/download";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

const EXAMPLE = `make,model,engine,year_from,year_to,sku,note
Peugeot,208,1.6 HDi,2012,2019,OIL-5W30-5L,3.75 L — every 15 000 km
Peugeot,208,,2012,,FLT-208,
Renault,Clio IV,,2013,2019,OIL-5W30-5L,4.8 L`;

/** The vehicle finder's data: which items fit which vehicles, kept as a spreadsheet. */
export default function VehiclesPage() {
  const t = useTranslations("vehicles");
  const tc = useTranslations("catalog");
  const { business, manage, base, can } = useBusiness();
  const [importOpen, setImportOpen] = useState(false);
  const exportCsv = useAction(async () => saveFile(await manage.fitments.export(), `${business.slug}-vehicles.csv`));

  return (
    <div className="max-w-3xl">
      <PageTitle title={t("title")} />
      <Link href={`${base}/products`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {tc("title")}</Link>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            <Button variant="secondary" loading={exportCsv.pending} onClick={() => void exportCsv.run()}>{tc("export")}</Button>
            {can("MANAGER") && <Button onClick={() => setImportOpen(true)}>{tc("import")}</Button>}
          </>
        }
      />
      {exportCsv.error && <div className="mb-4"><Alert tone="error">{exportCsv.error}</Alert></div>}
      <Card title={t("formatTitle")}>
        <div className="space-y-3 text-sm text-slate-600">
          <p>{t("formatHint")}</p>
          <ul className="list-disc space-y-1 ps-5">
            <li>{t("columnVehicle")}</li>
            <li>{t("columnEngine")}</li>
            <li>{t("columnYears")}</li>
            <li>{t("columnSku")}</li>
            <li>{t("columnNote")}</li>
          </ul>
          <pre dir="ltr" className="overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-800">{EXAMPLE}</pre>
          <p>{t("replaceHint")}</p>
        </div>
      </Card>
      <CsvImportDialog<FitmentImportResult>
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t("importTitle")}
        hint={t("replaceHint")}
        send={(csv, dryRun) => manage.fitments.import(csv, { dryRun })}
        summary={(result) => t("importSummary", { rows: result.rows, vehicles: result.vehicles, replaced: result.replaced })}
      />
    </div>
  );
}
