import { describe, expect, it } from "vitest";
import {
  confirmationDeadline,
  isOpenAt,
  openingHoursSchema,
  type OpeningHours,
} from "../src/modules/dispatch/opening-hours.js";

// Tunis is UTC+1 all year (no DST).
const TZ = "Africa/Tunis";
const weekdays: OpeningHours = {
  mon: [["08:00", "12:00"], ["14:00", "18:00"]],
  tue: [["08:00", "18:00"]],
  wed: [["08:00", "18:00"]],
  thu: [["08:00", "18:00"]],
  fri: [["08:00", "18:00"]],
};

// 2026-10-19 is a Monday.
const tunis = (iso: string) => new Date(`${iso}+01:00`);

describe("isOpenAt", () => {
  it("follows the weekly schedule in the business time zone", () => {
    expect(isOpenAt(weekdays, TZ, tunis("2026-10-19T08:00:00"))).toBe(true);
    expect(isOpenAt(weekdays, TZ, tunis("2026-10-19T07:59:00"))).toBe(false);
    expect(isOpenAt(weekdays, TZ, tunis("2026-10-19T13:00:00"))).toBe(false); // lunch break
    expect(isOpenAt(weekdays, TZ, tunis("2026-10-19T18:00:00"))).toBe(false); // end is exclusive
    expect(isOpenAt(weekdays, TZ, tunis("2026-10-18T10:00:00"))).toBe(false); // Sunday
  });

  it("treats no schedule as always open", () => {
    expect(isOpenAt(null, TZ, tunis("2026-10-18T03:00:00"))).toBe(true);
  });
});

describe("confirmationDeadline", () => {
  it("counts minutes from now while open", () => {
    expect(confirmationDeadline(weekdays, TZ, tunis("2026-10-19T09:00:00"), 5)).toEqual(tunis("2026-10-19T09:05:00"));
  });

  it("waits for opening when the order arrives at night", () => {
    expect(confirmationDeadline(weekdays, TZ, tunis("2026-10-19T23:30:00"), 5)).toEqual(tunis("2026-10-20T08:05:00"));
  });

  it("skips the weekend", () => {
    expect(confirmationDeadline(weekdays, TZ, tunis("2026-10-23T17:58:00"), 5)).toEqual(tunis("2026-10-26T08:03:00"));
  });

  it("carries remaining minutes across a lunch break", () => {
    expect(confirmationDeadline(weekdays, TZ, tunis("2026-10-19T11:57:00"), 5)).toEqual(tunis("2026-10-19T14:02:00"));
  });

  it("is a plain countdown without a schedule", () => {
    expect(confirmationDeadline(null, TZ, tunis("2026-10-18T03:00:00"), 10)).toEqual(tunis("2026-10-18T03:10:00"));
  });

  it("returns null for a schedule that is never open", () => {
    expect(confirmationDeadline({}, TZ, tunis("2026-10-19T09:00:00"), 5)).toBeNull();
  });

  it("handles daylight-saving changes (Paris, last Sunday of October)", () => {
    const paris: OpeningHours = { sun: [["09:00", "17:00"]], mon: [["09:00", "17:00"]] };
    // 2026-10-25: clocks go back at 03:00 CEST → 02:00 CET. 09:00 that day is UTC+1.
    const deadline = confirmationDeadline(paris, "Europe/Paris", new Date("2026-10-25T05:00:00Z"), 5);
    expect(deadline).toEqual(new Date("2026-10-25T08:05:00Z"));
    // The Saturday before is still UTC+2.
    expect(isOpenAt({ sat: [["09:00", "17:00"]] }, "Europe/Paris", new Date("2026-10-24T07:00:00Z"))).toBe(true);
    expect(isOpenAt({ sat: [["09:00", "17:00"]] }, "Europe/Paris", new Date("2026-10-24T06:59:00Z"))).toBe(false);
  });
});

describe("openingHoursSchema", () => {
  it("accepts a valid week and rejects overnight, overlapping or malformed intervals", () => {
    expect(openingHoursSchema.safeParse(weekdays).success).toBe(true);
    expect(openingHoursSchema.safeParse({ mon: [["22:00", "02:00"]] }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ mon: [["08:00", "12:00"], ["11:00", "14:00"]] }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ mon: [["8:00", "12:00"]] }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ monday: [["08:00", "12:00"]] }).success).toBe(false);
  });
});
