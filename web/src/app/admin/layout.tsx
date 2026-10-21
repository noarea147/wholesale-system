import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { RequireSession } from "@/components/auth/require-session";
import { SiteHeader } from "@/components/site/site-header";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        <Suspense>
          <RequireSession>
            <AdminShell>{children}</AdminShell>
          </RequireSession>
        </Suspense>
      </main>
    </div>
  );
}
