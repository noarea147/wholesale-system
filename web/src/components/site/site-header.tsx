import Link from "next/link";
import { serverConfig } from "@/lib/config.server";
import { AccountMenu } from "./account-menu";
import { LocaleSwitcher } from "./locale-switcher";

/** `wide`: aligned with the dashboard's full-width layout. */
export function SiteHeader({ wide = false }: { wide?: boolean }) {
  const { platformName } = serverConfig();
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className={`mx-auto flex h-16 items-center justify-between gap-4 px-4 ${wide ? "max-w-7xl" : "max-w-6xl"}`}>
        <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
          <img src="/icon.svg" alt="" className="size-7" />
          {platformName}
        </Link>
        <div className="flex items-center gap-3">
          <LocaleSwitcher />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
