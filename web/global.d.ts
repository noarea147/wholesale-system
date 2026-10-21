import type en from "./messages/en.json";
import type { FormattingLocale } from "./src/i18n/locales";

// Translation keys are type-checked against the English messages (fr.json must match: see tests).
declare module "next-intl" {
  interface AppConfig {
    Messages: typeof en;
    // What next-intl holds: the formatting locale (Arabic with Western digits); languageOf() gives the language.
    Locale: FormattingLocale;
  }
}
