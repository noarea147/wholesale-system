import { Suspense, type ReactNode } from "react";
import { RequireSession } from "@/components/auth/require-session";
import { SiteHeader } from "@/components/site/site-header";
import { Toaster } from "@/components/ui/toast";

export default function DashboardRootLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader wide />
      <Suspense>
        <RequireSession>
          <Toaster>{children}</Toaster>
        </RequireSession>
      </Suspense>
    </div>
  );
}
