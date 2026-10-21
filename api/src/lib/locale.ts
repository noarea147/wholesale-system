/** Languages the platform writes to people in (emails, notifications). Arabic is right-to-left. */
export const LOCALES = ["fr", "en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

/** Languages invoices and credit notes are printed in (their layout is left-to-right). */
export const DOCUMENT_LOCALES = ["fr", "en"] as const;
export type DocumentLocale = (typeof DOCUMENT_LOCALES)[number];

export const isRightToLeft = (locale: Locale) => locale === "ar";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** The first supported language of an Accept-Language header ("fr-TN,fr;q=0.9,en;q=0.8" → "fr"). */
export function pickLocale(acceptLanguage: string | undefined, fallback: Locale): Locale {
  for (const part of (acceptLanguage ?? "").split(",")) {
    const language = part.split(";")[0]!.trim().slice(0, 2).toLowerCase();
    if (isLocale(language)) return language;
  }
  return fallback;
}

/** A stored language (a CHECK constraint allows only LOCALES) as a typed value. */
export function asLocale(value: string): Locale {
  return isLocale(value) ? value : "fr";
}

/** The document language for a stored or requested one: Arabic speakers get French documents, as is usual in the Maghreb. */
export function asDocumentLocale(value: string): DocumentLocale {
  return (DOCUMENT_LOCALES as readonly string[]).includes(value) ? (value as DocumentLocale) : "fr";
}
