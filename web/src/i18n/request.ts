import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, formattingLocale, isLocale, LOCALE_COOKIE, locales, type Locale } from "./locales";

/** The visitor's choice (cookie), else their browser's preference, else French. No locale in URLs. */
async function resolveLocale(): Promise<Locale> {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(chosen)) return chosen;
  const accepted = (await headers()).get("accept-language") ?? "";
  for (const part of accepted.split(",")) {
    const language = part.split(";")[0]!.trim().slice(0, 2).toLowerCase();
    if (isLocale(language)) return language;
  }
  return defaultLocale;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return {
    locale: formattingLocale(locale),
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: process.env.TIME_ZONE || "Africa/Tunis",
  };
});

export { locales };
