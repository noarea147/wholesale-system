import { getTranslations } from "next-intl/server";
import { serverConfig } from "@/lib/config.server";

/** A legal page: sections of the given namespace, with the operator's name and contact filled in. */
export async function LegalPage({ page }: { page: "privacy" | "terms" }) {
  const t = await getTranslations(`legal.${page}`);
  const { operatorName, contactEmail, platformName } = serverConfig();
  const values = { operator: operatorName, email: contactEmail, platform: platformName };
  const sections = t.raw("sections") as { title: string; body: string }[];
  return (
    <article className="mx-auto max-w-3xl space-y-6 text-slate-700">
      <h1 className="text-3xl font-bold text-slate-900">{t("title", values)}</h1>
      <p className="text-sm text-slate-500">{t("intro", values)}</p>
      {sections.map((section) => (
        <section key={section.title} className="space-y-2">
          <h2 className="text-lg font-semibold text-slate-900">{section.title}</h2>
          {fill(section.body, values).split("\n").map((paragraph, i) => <p key={i} className="leading-relaxed">{paragraph}</p>)}
        </section>
      ))}
    </article>
  );
}

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}
