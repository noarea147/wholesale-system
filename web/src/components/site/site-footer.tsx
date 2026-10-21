import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { serverConfig } from "@/lib/config.server";

export async function SiteFooter() {
  const t = await getTranslations("nav");
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-4 py-8 text-sm text-slate-500">
        <span>
          © {new Date().getFullYear()} {serverConfig().operatorName} · {t("footer")}
        </span>
        <span className="flex gap-4">
          <Link href="/legal/terms" className="hover:text-slate-800">{t("terms")}</Link>
          <Link href="/legal/privacy" className="hover:text-slate-800">{t("privacy")}</Link>
          <a href={`mailto:${serverConfig().contactEmail}`} className="hover:text-slate-800">{serverConfig().contactEmail}</a>
        </span>
      </div>
    </footer>
  );
}
