"use client";

import type { PublicProduct } from "@commerce/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useApi, useSession } from "@/lib/api/client";
import { Button } from "../ui/button";
import { Alert, EmptyState } from "../ui/feedback";
import { ProductCard } from "./product-card";
import type { Vehicle } from "./vehicle-finder";
import { useShop } from "./shop-context";

interface Page {
  items: PublicProduct[];
  nextCursor: string | null;
  pricing: "RETAIL" | "WHOLESALE";
}

/**
 * The product grid. The first page comes from the server (fast, indexable, retail prices);
 * a signed-in trade customer's prices are fetched again in the browser with their session.
 */
export function Catalogue({ initial, q, category, vehicle = {} }: { initial: Page; q?: string; category?: string; vehicle?: Vehicle }) {
  const t = useTranslations("shop");
  const api = useApi();
  const { slug } = useShop();
  const { status, user } = useSession();
  const viewer = status === "signedIn" ? user?.id : "visitor";

  const query = useInfiniteQuery({
    queryKey: ["catalogue", slug, q, category, vehicle, viewer],
    queryFn: ({ pageParam }) => api.shop(slug).products({ q, category, ...vehicle, cursor: pageParam ?? undefined, limit: 24 }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    ...(viewer === "visitor" ? { initialData: { pages: [initial], pageParams: [null] } } : {}),
    enabled: status !== "loading",
  });

  const pages = query.data?.pages ?? [initial];
  const products = pages.flatMap((page) => page.items);
  const wholesale = pages[0]?.pricing === "WHOLESALE";

  if (products.length === 0) {
    return <EmptyState title={vehicle.make ? t("vehicle.none") : q ? t("noResults", { q }) : t("emptyCatalogue")} />;
  }
  return (
    <div className="space-y-6">
      {wholesale && <Alert tone="info">{t("wholesaleNotice")}</Alert>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} shopSlug={slug} />
        ))}
      </div>
      {query.hasNextPage && (
        <div className="text-center">
          <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {t("more")}
          </Button>
        </div>
      )}
    </div>
  );
}
