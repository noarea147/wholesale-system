"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { useApi, useSession } from "@/lib/api/client";
import { languageOf, LOCALE_NAMES, locales } from "@/i18n/locales";

export function LocaleSwitcher() {
  const current = languageOf(useLocale());
  const t = useTranslations("nav");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const api = useApi();
  const { user } = useSession();
  return (
    <div className="flex items-center gap-1 text-xs font-medium" aria-label={t("language")} role="group">
      {locales.map((locale) => (
        <button
          key={locale}
          type="button"
          disabled={pending || locale === current}
          aria-pressed={locale === current}
          aria-label={LOCALE_NAMES[locale].name}
          lang={locale}
          onClick={() =>
            startTransition(async () => {
              await setLocale(locale);
              // Signed in: emails and notifications follow the new language too.
              if (user && user.locale !== locale) await api.me.updateProfile({ locale }).catch(() => undefined);
              router.refresh();
            })
          }
          className="rounded px-1.5 py-1 text-slate-500 hover:text-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white"
        >
          <span lang={locale}>{LOCALE_NAMES[locale].short}</span>
        </button>
      ))}
    </div>
  );
}
