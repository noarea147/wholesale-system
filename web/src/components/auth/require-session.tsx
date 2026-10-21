"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useSession } from "@/lib/api/client";
import { withNext } from "@/lib/navigation";
import { Loading } from "../ui/feedback";

/** Pages for signed-in users only: visitors are sent to sign in, then brought back. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    if (status === "signedOut") router.replace(withNext("/login", search ? `${pathname}?${search}` : pathname));
  }, [status, router, pathname, search]);
  return status === "signedIn" ? <>{children}</> : <Loading />;
}
