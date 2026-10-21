import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";

export default async function HomePage() {
  const t = await getTranslations("home");
  const features = [
    [t("f1"), t("f1d")],
    [t("f2"), t("f2d")],
    [t("f3"), t("f3d")],
    [t("f4"), t("f4d")],
  ] as const;
  return (
    <div className="py-6 sm:py-12">
      <section className="max-w-3xl">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">{t("title")}</h1>
        <p className="mt-4 text-lg text-slate-600">{t("subtitle")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/dashboard/new" size="lg">
            {t("start")}
          </ButtonLink>
          <ButtonLink href="/login" variant="secondary" size="lg">
            {t("signIn")}
          </ButtonLink>
          <ButtonLink href="/shops" variant="ghost" size="lg">
            {t("browseShops")}
          </ButtonLink>
        </div>
      </section>
      <section className="mt-16 grid gap-4 sm:grid-cols-2">
        {features.map(([title, text]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            <p className="mt-2 text-sm text-slate-600">{text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
