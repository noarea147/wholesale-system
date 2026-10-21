"use client";

import { isApiError } from "@commerce/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiProvider } from "@/lib/api/client";

export function Providers({ apiUrl, locale, children }: { apiUrl: string; locale: string; children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            // Retrying a 4xx never helps (not found, forbidden, invalid).
            retry: (count, error) => count < 2 && !(isApiError(error) && error.status < 500),
            refetchOnWindowFocus: true,
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider apiUrl={apiUrl} locale={locale}>
        {children}
      </ApiProvider>
    </QueryClientProvider>
  );
}
