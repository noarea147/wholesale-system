import { z } from "zod";

/**
 * Weekly opening hours in the business's time zone, e.g.
 *   { "mon": [["08:00", "12:30"], ["14:00", "19:00"]], "sat": [["09:00", "13:00"]] }
 * A missing day is closed. `null` (no schedule) means always open.
 * Intervals cannot cross midnight: split "22:00–02:00" into two days.
 *
 * Pure functions on top of Intl — no date library, DST-safe.
 */

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Weekday = (typeof WEEKDAYS)[number];
export type OpeningHours = Partial<Record<Weekday, [string, string][]>>;

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use HH:MM (24h)");

const daySchema = z
  .array(z.tuple([timeSchema, timeSchema]))
  .max(4)
  .refine((intervals) => intervals.every(([start, end]) => toMinutes(start) < toMinutes(end)), {
    message: "Each interval must end after it starts (split overnight hours across two days)",
  })
  .refine(
    (intervals) => {
      const sorted = [...intervals].sort((a, b) => toMinutes(a[0]) - toMinutes(b[0]));
      return sorted.every((interval, i) => i === 0 || toMinutes(sorted[i - 1]![1]) <= toMinutes(interval[0]));
    },
    { message: "Intervals must not overlap" },
  );

export const openingHoursSchema = z.strictObject(
  Object.fromEntries(WEEKDAYS.map((day) => [day, daySchema.optional()])) as Record<Weekday, z.ZodOptional<typeof daySchema>>,
);

export const timezoneSchema = z.string().refine(isValidTimezone, { message: "Unknown IANA time zone" });

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours! * 60 + minutes!;
}

// ─────────────── Time-zone arithmetic ───────────────

/** Local calendar date and wall-clock time of an instant in a time zone. */
function localParts(at: Date, timezone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return parts;
}

/** Offset of the time zone from UTC at `at`, in milliseconds. */
function offsetMs(at: Date, timezone: string): number {
  const p = localParts(at, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant at which the wall clock in `timezone` shows date (y, m, d) and `minutes` past midnight. */
function zonedToUtc(timezone: string, year: number, month: number, day: number, minutes: number): Date {
  const guess = Date.UTC(year, month - 1, day, 0, minutes);
  const first = guess - offsetMs(new Date(guess), timezone);
  const second = guess - offsetMs(new Date(first), timezone); // corrects across DST changes
  return new Date(second);
}

// ─────────────── Schedule queries ───────────────

interface Interval {
  start: Date;
  end: Date;
}

/** Concrete open intervals around `from` (yesterday through the next 8 days), sorted. */
function intervalsAround(hours: OpeningHours, timezone: string, from: Date): Interval[] {
  const today = localParts(from, timezone);
  const intervals: Interval[] = [];
  for (let offset = -1; offset <= 8; offset++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    for (const [start, end] of hours[WEEKDAYS[date.getUTCDay()]!] ?? []) {
      intervals.push({
        start: zonedToUtc(timezone, y, m, d, toMinutes(start)),
        end: zonedToUtc(timezone, y, m, d, toMinutes(end)),
      });
    }
  }
  return intervals.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function isOpenAt(hours: OpeningHours | null, timezone: string, at: Date): boolean {
  if (!hours) return true;
  return intervalsAround(hours, timezone, at).some((interval) => interval.start <= at && at < interval.end);
}

/**
 * When a location must confirm an order received at `from`: it gets `minutes` of its own
 * opening time. An order placed at night therefore waits for the morning instead of timing out.
 * Returns null for a schedule with no opening hours at all (the order must be escalated).
 */
export function confirmationDeadline(
  hours: OpeningHours | null,
  timezone: string,
  from: Date,
  minutes: number,
): Date | null {
  if (!hours) return new Date(from.getTime() + minutes * 60_000);

  let remainingMs = minutes * 60_000;
  for (const interval of intervalsAround(hours, timezone, from)) {
    if (interval.end <= from) continue;
    const start = interval.start > from ? interval.start : from;
    const available = interval.end.getTime() - start.getTime();
    if (available >= remainingMs) return new Date(start.getTime() + remainingMs);
    remainingMs -= available;
  }
  return null;
}
