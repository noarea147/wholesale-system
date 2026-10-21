"use client";

import type { Money } from "@commerce/sdk";
import { useLocale } from "next-intl";
import { formatMoney } from "@/lib/money";

export function Price({ money, className = "" }: { money: Money; className?: string }) {
  const locale = useLocale();
  return <span className={`tabular-nums ${className}`}>{formatMoney(money, locale)}</span>;
}
