"use client";

import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";

/** A cursor-paginated list ("Load more"): items of every loaded page, plus the first page's extra meta. */
export function usePaged<Page extends { items: unknown[]; nextCursor: string | null }>(
  queryKey: QueryKey,
  fetchPage: (cursor: string | undefined) => Promise<Page>,
  options: { enabled?: boolean; refetchInterval?: number } = {},
) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    ...options,
  });
  return {
    ...query,
    items: (query.data?.pages.flatMap((page) => page.items) ?? []) as Page["items"],
    first: query.data?.pages[0],
  };
}
