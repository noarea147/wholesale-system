"use client";

import { isApiError } from "@commerce/sdk";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { useAction } from "@/lib/use-action";

type RowError = { row: number; column?: string; message: string };

/**
 * Spreadsheet import in two steps: check the file (dry run, every problem listed by row), then
 * apply. Nothing changes until the person confirms.
 */
export function CsvImportDialog<Result>({
  open,
  onClose,
  title,
  hint,
  send,
  summary,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hint: ReactNode;
  send: (csv: string, dryRun: boolean) => Promise<Result>;
  summary: (result: Result) => ReactNode;
  onImported?: () => void | Promise<void>;
}) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const run = useAction(async (dryRun: boolean) => {
    setRowErrors([]);
    try {
      return await send(csv!, dryRun);
    } catch (error) {
      if (isApiError(error, "IMPORT_INVALID")) setRowErrors((error.details as { errors?: RowError[] }).errors ?? []);
      throw error;
    }
  });
  const close = () => {
    setCsv(null);
    setPreview(null);
    setDone(null);
    setRowErrors([]);
    onClose();
  };
  const result = done ?? preview;
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      footer={
        done ? (
          <Button onClick={close}>{tc("close")}</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
            {preview ? (
              <Button
                loading={run.pending}
                onClick={async () => {
                  const applied = await run.run(false);
                  if (applied.ok) {
                    setDone(applied.value);
                    await onImported?.();
                  }
                }}
              >
                {t("importApply")}
              </Button>
            ) : (
              <Button disabled={!csv} loading={run.pending} onClick={async () => { const checked = await run.run(true); if (checked.ok) setPreview(checked.value); }}>
                {t("importCheck")}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="space-y-4 text-sm">
        <div className="text-slate-600">{hint}</div>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label={title}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setPreview(null);
            setCsv(file ? await file.text() : null);
          }}
        />
        {run.error && <Alert tone="error">{run.error}</Alert>}
        {rowErrors.length > 0 && (
          <ul className="max-h-48 list-disc space-y-1 overflow-y-auto ps-5 text-red-700">
            {rowErrors.slice(0, 50).map((e, i) => <li key={i}>{t("importRow", { row: e.row, message: e.column ? `${e.column}: ${e.message}` : e.message })}</li>)}
          </ul>
        )}
        {result && (
          <Alert tone={done ? "success" : "info"} title={done ? t("importDone") : t("importPreview")}>
            {summary(result)}
          </Alert>
        )}
      </div>
    </Dialog>
  );
}
