"use client";

import { useTranslations } from "next-intl";
import { Button } from "./button";

export function LoadMore({ query }: { query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  const t = useTranslations("common");
  if (!query.hasNextPage) return null;
  return (
    <div className="mt-4 text-center">
      <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
        {t("loadMore")}
      </Button>
    </div>
  );
}
