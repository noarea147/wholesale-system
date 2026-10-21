"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { TextArea } from "@/components/ui/form";
import { useAction } from "@/lib/use-action";

export interface ReasonRequest {
  title: string;
  hint?: ReactNode;
  confirm: string;
  danger?: boolean;
  run: (reason: string) => Promise<unknown>;
}

/** Every admin action asks why: the reason goes to the audit log with the admin's name. */
export function ReasonDialog({ request, onClose, onDone }: { request: ReasonRequest | null; onClose: () => void; onDone: () => void | Promise<void> }) {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  const act = useAction(async () => {
    await request!.run(reason.trim());
    setReason("");
    onClose();
    await onDone();
  });
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      title={request?.title ?? ""}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
          <Button variant={request?.danger ? "danger" : "primary"} disabled={reason.trim().length < 3} loading={act.pending} onClick={() => void act.run()}>
            {request?.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {request?.hint && <p className="text-sm text-slate-600">{request.hint}</p>}
        {act.error && <Alert tone="error">{act.error}</Alert>}
        <TextArea label={t("reason")} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint={t("reasonHint")} />
      </div>
    </Dialog>
  );
}
