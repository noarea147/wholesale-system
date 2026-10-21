import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Catalogue } from "@/components/shop/catalogue";
import { VehicleFinder, type Vehicle } from "@/components/shop/vehicle-finder";
import { serverApi } from "@/lib/api/server";

export default async function ShopHomePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; category?: string; make?: string; model?: string; engine?: string; year?: string }>;
}) {
  const { slug } = await params;
  const { q, category, ...search } = await searchParams;
  const t = await getTranslations("shop");
  const shop = (await serverApi()).shop(slug);
  // A vehicle is only applied whole (make and model), as the API requires.
  const name = (value?: string) => value?.trim().slice(0, 80) || undefined;
  const [make, model, engine] = [name(search.make), name(search.model), name(search.engine)];
  const year = Number(search.year);
  const vehicle: Vehicle =
    make && model ? { make, model, ...(engine ? { engine } : {}), ...(Number.isInteger(year) && year >= 1900 && year <= 2100 ? { year } : {}) } : {};
  const [categories, products, vehicles] = await Promise.all([
    shop.categories(),
    shop.products({ q: q || undefined, category, ...vehicle, limit: 24 }),
    shop.vehicles(vehicle.make ? { make: vehicle.make, model: vehicle.model } : {}),
  ]);
  const roots = categories.filter((c) => !c.parentId);

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm whitespace-nowrap ${active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`;
  return (
    <div className="space-y-6">
      {roots.length > 0 && (
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label={t("categories")}>
          <Link href={`/shops/${slug}`} className={chip(!category)}>
            {t("allProducts")}
          </Link>
          {roots.map((c) => (
            <Link key={c.id} href={`/shops/${slug}?category=${c.slug}`} className={chip(category === c.slug)}>
              {c.name}
            </Link>
          ))}
        </nav>
      )}
      {vehicles.makes.length > 0 && <VehicleFinder initial={vehicles} current={vehicle} />}
      {vehicle.make && (
        <h1 className="flex flex-wrap items-baseline gap-3 text-lg font-semibold">
          {t("vehicle.fits", { vehicle: [vehicle.make, vehicle.model, vehicle.engine, vehicle.year].filter(Boolean).join(" ") })}
          <Link href={`/shops/${slug}`} className="text-sm font-normal text-brand-600 hover:underline">{t("vehicle.clear")}</Link>
        </h1>
      )}
      {q && <h1 className="text-lg font-semibold">{t("resultsFor", { q })}</h1>}
      <Catalogue key={`${q}|${category}|${JSON.stringify(vehicle)}`} initial={products} q={q || undefined} category={category} vehicle={vehicle} />
    </div>
  );
}
