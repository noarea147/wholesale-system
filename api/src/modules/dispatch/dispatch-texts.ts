import type { Locale } from "../../lib/locale.js";

/**
 * Why an order moved, as data — written out at the last moment in the reader's language:
 * the order history in the business's, each notification in its recipient's. What staff typed
 * (a rejection reason) stays as they wrote it.
 */
export type DispatchReason =
  | { kind: "timeout"; location: string }
  | { kind: "rejected"; location: string; text: string }
  | { kind: "reassigned"; location: string }
  | { kind: "noHours"; location: string };

export interface DispatchCause {
  reason: DispatchReason;
  /** No other location could take the order (it is escalated). */
  noOther?: boolean;
}

const en = {
  timeout: (location: string) => `${location} did not confirm in time`,
  rejected: (location: string, text: string) => `Rejected by ${location}: ${text}`,
  reassigned: (location: string) => `Reassigned from ${location} by a manager`,
  noHours: (location: string) => `${location} has no opening hours to confirm it`,
  noOther: "no other location can take it",
  movedTo: (location: string) => `moved to ${location}`,
  escalated: "escalated to managers",
  then: "; ",
  arrow: "→",
};

const fr: typeof en = {
  timeout: (location) => `${location} n'a pas confirmé à temps`,
  rejected: (location, text) => `Refusée par ${location} : ${text}`,
  reassigned: (location) => `Réattribuée depuis ${location} par un responsable`,
  noHours: (location) => `${location} n'a pas d'horaires pour la confirmer`,
  noOther: "aucun autre magasin ne peut la prendre",
  movedTo: (location) => `transférée à ${location}`,
  escalated: "transmise aux responsables",
  then: " ; ",
  arrow: "→",
};

const ar: typeof en = {
  timeout: (location) => `لم يؤكّد ${location} الطلب في الوقت المحدّد`,
  rejected: (location, text) => `رفضه ${location}: ${text}`,
  reassigned: (location) => `أعاد مسؤول توجيهه من ${location}`,
  noHours: (location) => `ليست لدى ${location} ساعات عمل لتأكيده`,
  noOther: "لا يوجد فرع آخر يمكنه أخذه",
  movedTo: (location) => `نُقل إلى ${location}`,
  escalated: "أُحيل إلى المسؤولين",
  then: "؛ ",
  arrow: "←", // read right to left
};

const TEXTS: Record<Locale, typeof en> = { en, fr, ar };

export function causeText(cause: DispatchCause, locale: Locale): string {
  const t = TEXTS[locale];
  const { reason } = cause;
  const base =
    reason.kind === "timeout"
      ? t.timeout(reason.location)
      : reason.kind === "rejected"
        ? t.rejected(reason.location, reason.text)
        : reason.kind === "reassigned"
          ? t.reassigned(reason.location)
          : t.noHours(reason.location);
  return cause.noOther ? `${base}${t.then}${t.noOther}` : base;
}

/** The order-history line: why, and what happened. */
export function historyText(cause: DispatchCause, locale: Locale, outcome: { movedTo: string } | "escalated"): string {
  const t = TEXTS[locale];
  return `${causeText(cause, locale)} ${t.arrow} ${outcome === "escalated" ? t.escalated : t.movedTo(outcome.movedTo)}`;
}
