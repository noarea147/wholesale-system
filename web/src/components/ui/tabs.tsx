"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Section navigation; the tab whose path matches (exactly, or as a prefix when `prefix`) is active. */
export function TabNav({ tabs }: { tabs: { href: string; label: string; prefix?: boolean }[] }) {
  const pathname = usePathname();
  return (
    <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-slate-200 px-4">
      {tabs.map((tab) => {
        const active = tab.prefix ? pathname.startsWith(tab.href) : pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-slate-500 hover:text-slate-800 aria-[current=page]:border-brand-600 aria-[current=page]:text-brand-700"
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
