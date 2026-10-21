import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { serverApi } from "@/lib/api/server";

export async function generateMetadata() {
  return { title: (await getTranslations("shops"))("title") };
}

/** The directory of active shops, searchable by name. */
export default async function ShopsPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const t = await getTranslations("shops");
  const { q, cursor } = await searchParams;
  const query = q?.trim().slice(0, 100) || undefined;
  const page = await (await serverApi()).shops({ limit: 48, ...(query ? { q: query } : {}), ...(cursor && /^[0-9a-f-]{36}$/i.test(cursor) ? { cursor } : {}) });
  const next = page.nextCursor ? `/shops?${new URLSearchParams({ ...(query ? { q: query } : {}), cursor: page.nextCursor })}` : null;
  return (
    <div className="py-6">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <form action="/shops" role="search" className="mb-6 max-w-md">
        <input name="q" type="search" defaultValue={query} placeholder={t("search")} aria-label={t("search")} className={inputClass} />
      </form>
      {page.items.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {page.items.map((shop) => (
            <li key={shop.slug}>
              <Link href={`/shops/${shop.slug}`} className="block rounded-xl border border-slate-200 bg-white p-4 font-medium text-slate-900 hover:border-brand-300 hover:bg-brand-50">
                {shop.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <div className="mt-6">
          <ButtonLink href={next} variant="secondary">{t("more")}</ButtonLink>
        </div>
      )}
    </div>
  );
}
