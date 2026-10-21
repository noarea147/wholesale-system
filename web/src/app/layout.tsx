import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { ErrorTracking } from "@/components/error-tracking";
import { Providers } from "@/components/providers";
import { isRightToLeft, languageOf } from "@/i18n/locales";
import { serverConfig } from "@/lib/config.server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { platformName } = serverConfig();
  return { title: { default: platformName, template: `%s · ${platformName}` }, icons: { icon: "/icon.svg" } };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1f57c7" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const { publicApiUrl, sentryDsn, sentryEnvironment } = serverConfig();
  return (
    <html lang={languageOf(locale)} dir={isRightToLeft(locale) ? "rtl" : "ltr"}>
      <body className="min-h-dvh">
        <ErrorTracking dsn={sentryDsn} environment={sentryEnvironment} />
        <NextIntlClientProvider>
          <Providers apiUrl={publicApiUrl} locale={languageOf(locale)}>
            {children}
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
