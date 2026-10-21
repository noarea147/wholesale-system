export const locales = ["fr", "en", "ar"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "fr";
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** Each language in its own words, for the language switcher: a short label and the full name. */
export const LOCALE_NAMES: Record<Locale, { short: string; name: string }> = {
  fr: { short: "FR", name: "Français" },
  en: { short: "EN", name: "English" },
  ar: { short: "عربي", name: "العربية" },
};

/** Arabic is written right to left: the whole page mirrors (the layout uses logical CSS properties). */
export const isRightToLeft = (locale: string) => languageOf(locale) === "ar";

/**
 * The locale numbers and dates are formatted with. Arabic keeps Western digits (45.000, 21/10/2026),
 * as on prices, phones and invoices across the Maghreb.
 */
export type FormattingLocale = "fr" | "en" | "ar-u-nu-latn";
export const formattingLocale = (locale: Locale): FormattingLocale => (locale === "ar" ? "ar-u-nu-latn" : locale);

/** The language of a formatting locale: "ar-u-nu-latn" → "ar". */
export const languageOf = (tag: string): Locale => {
  const language = tag.slice(0, 2);
  return isLocale(language) ? language : defaultLocale;
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}
