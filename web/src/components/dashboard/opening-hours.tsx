"use client";

import { useTranslations } from "next-intl";
import { Button } from "../ui/button";
import { inputClass } from "../ui/form";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type Day = (typeof WEEKDAYS)[number];
export type Hours = Partial<Record<Day, [string, string][]>>;

/** Weekly hours: each day closed, or one or two opening periods (e.g. 08:00–12:30 and 14:00–19:00). */
export function OpeningHoursEditor({ value, onChange }: { value: Hours | null; onChange: (hours: Hours | null) => void }) {
  const t = useTranslations("locations");
  if (value === null) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-slate-600">{t("alwaysOpen")}</span>
        <Button size="sm" variant="secondary" onClick={() => onChange({ mon: [["08:00", "18:00"]], tue: [["08:00", "18:00"]], wed: [["08:00", "18:00"]], thu: [["08:00", "18:00"]], fri: [["08:00", "18:00"]], sat: [["08:00", "13:00"]] })}>
          {t("setHours")}
        </Button>
      </div>
    );
  }
  const setDay = (day: Day, periods: [string, string][]) => {
    const next = { ...value };
    if (periods.length === 0) delete next[day];
    else next[day] = periods;
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {WEEKDAYS.map((day) => {
        const periods = value[day] ?? [];
        return (
          <div key={day} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-24 font-medium">{t(`days.${day}`)}</span>
            {periods.length === 0 && <span className="text-slate-400">{t("closed")}</span>}
            {periods.map((period, i) => (
              <span key={i} className="flex items-center gap-1">
                <input type="time" aria-label={t("opens")} value={period[0]} onChange={(e) => setDay(day, periods.map((p, j) => (j === i ? [e.target.value, p[1]] : p)))} className={`${inputClass} w-28`} />
                –
                <input type="time" aria-label={t("closes")} value={period[1]} onChange={(e) => setDay(day, periods.map((p, j) => (j === i ? [p[0], e.target.value] : p)))} className={`${inputClass} w-28`} />
                <button type="button" className="px-1 text-slate-400 hover:text-red-600" aria-label={t("removePeriod")} onClick={() => setDay(day, periods.filter((_, j) => j !== i))}>✕</button>
              </span>
            ))}
            {periods.length < 2 && (
              <button type="button" className="text-brand-600 hover:underline" onClick={() => setDay(day, [...periods, periods.length ? ["14:00", "19:00"] : ["08:00", "18:00"]])}>
                + {periods.length ? t("addPeriod") : t("open")}
              </button>
            )}
          </div>
        );
      })}
      <button type="button" className="text-sm text-slate-500 underline" onClick={() => onChange(null)}>{t("makeAlwaysOpen")}</button>
    </div>
  );
}
