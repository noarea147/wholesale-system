"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/** "Confirm within 4 min" — ticking — or "Overdue" once the deadline passed (the order moves on soon). */
export function ConfirmDeadline({ confirmBy }: { confirmBy: string | null }) {
  const t = useTranslations("desk");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  if (!confirmBy) return null;
  const minutes = Math.ceil((new Date(confirmBy).getTime() - now) / 60_000);
  return minutes > 0 ? (
    <span className={minutes <= 3 ? "font-semibold text-red-600" : "text-amber-700"}>{t("confirmWithin", { minutes })}</span>
  ) : (
    <span className="font-semibold text-red-600">{t("overdue")}</span>
  );
}
