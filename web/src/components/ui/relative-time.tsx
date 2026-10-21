"use client";

import { useFormatter, useNow } from "next-intl";

/** "5 minutes ago", kept current while the page stays open (order desks stay open all day). */
export function RelativeTime({ date }: { date: string }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 });
  return <time dateTime={date} title={format.dateTime(new Date(date), { dateStyle: "medium", timeStyle: "short" })}>{format.relativeTime(new Date(date), now)}</time>;
}
