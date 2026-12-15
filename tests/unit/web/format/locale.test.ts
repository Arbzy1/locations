import { afterEach, describe, expect, it } from "vitest";
import { currentWeekStart, regionalEnglish, setLocaleChoice, weekStartOf } from "@locations/web/lib/locale";
import {
  formatDate,
  formatDateTime,
  formatHour,
  formatMilesOrKm,
  formatMonth,
  formatMonthYear,
  formatNumber,
  formatTime,
  UK_LOCALE,
} from "@locations/web/utils/format";

/** Some versions put a narrow space before AM and PM. */
const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");

describe("dates and numbers in the reader's format", () => {
  afterEach(() => {
    setLocaleChoice({ dateFormat: "auto", weekStart: "auto" });
  });

  it.each([
    ["en-GB", "15 Mar 2026", "14:35", "12,345.6"],
    ["en-US", "Mar 15, 2026", "2:35 PM", "12,345.6"],
    ["de-DE", "15 Mar 2026", "14:35", "12.345,6"],
  ])("%s", (language, date, time, number) => {
    Object.defineProperty(navigator, "language", { value: language, configurable: true });
    expect(formatDate("2026-03-15")).toContain(date);
    expect(plain(formatTime("2026-03-15T14:35:00Z", "UTC"))).toBe(time);
    expect(formatNumber(12345.6, 1)).toBe(number);
    expect(formatMonth("2026-03")).toBe("March 2026");
    Object.defineProperty(navigator, "language", { value: "en-GB", configurable: true });
  });

  it("follows a chosen format over the browser, but not on UK mileage pages", () => {
    setLocaleChoice({ dateFormat: "en-US" });
    expect(plain(formatHour(0))).toBe("12:00 AM");
    expect(formatMonthYear("2026-03-15")).toBe("Mar 2026");
    expect(formatTime("2026-03-15T14:35:00Z", "UTC", UK_LOCALE)).toBe("14:35");
    expect(formatMilesOrKm(1234.4, "mi")).toBe("1,234 mi");
  });

  it("uses the right clock on both sides of a clock change", () => {
    // New York goes forward at 07:00 UTC on 8 March 2026 and back at 06:00 UTC on 1 November.
    expect(formatTime("2026-03-08T06:59:00Z", "America/New_York")).toBe("01:59");
    expect(formatTime("2026-03-08T07:00:00Z", "America/New_York")).toBe("03:00");
    expect(formatTime("2026-11-01T05:30:00Z", "America/New_York")).toBe("01:30");
    expect(formatTime("2026-11-01T06:30:00Z", "America/New_York")).toBe("01:30");
    expect(formatDateTime("2026-03-29T00:30:00Z", "Europe/London")).toBe("29 Mar 2026, 00:30");
    expect(formatDateTime("2026-03-29T01:30:00Z", "Europe/London")).toBe("29 Mar 2026, 02:30");
  });

  it("shows a bad date as it came, instead of breaking the page", () => {
    expect(formatDate("not a date")).toBe("not a date");
    expect(formatDateTime("")).toBe("");
  });
});

describe("regions", () => {
  it("keeps English words and takes the region from the browser's language", () => {
    expect(["de-DE", "de", "en-US", "fr-CA"].map(regionalEnglish)).toEqual(["en-DE", "en-DE", "en-US", "en-CA"]);
    expect(regionalEnglish(undefined)).toBe("en-GB");
    expect(regionalEnglish("not_a_language!")).toBe("en-GB");
  });

  it("starts the week on the region's day unless one is chosen", () => {
    expect([weekStartOf("en-GB"), weekStartOf("en-US"), weekStartOf("en-DE"), weekStartOf("en-EG")]).toEqual([1, 0, 1, 6]);
    expect(currentWeekStart()).toBe(1);
    setLocaleChoice({ weekStart: "sunday" });
    expect(currentWeekStart()).toBe(0);
    setLocaleChoice({ weekStart: "auto" });
  });
});
