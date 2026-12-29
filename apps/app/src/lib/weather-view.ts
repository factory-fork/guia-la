import type { createT } from "@/i18n";
import { dayIn } from "@/lib/river-day";
import type { Weather, WeatherDay } from "@/lib/weather";

/**
 * What the weather page works out from a forecast (issue #228): which days it
 * lists, where a temperature sits, where the sun is, and how it writes times.
 * Pure: the caller passes the server's time, and every date is the
 * forecast's own, in its own zone.
 */

/** A translate function: the route's createT(locale), or a test stand-in. */
export type Translate = ReturnType<typeof createT>;

/** How many hours the strip shows: the present one, then seven after it. */
export const HOUR_COLUMNS = 8;
/** The days after today that the page lists. */
export const DAYS_SHOWN = 5;

/**
 * The day that holds `now` in the forecast's zone, when the forecast lists
 * it. It is looked up by the island's calendar and never by the phone's.
 */
export function today(
  days: Weather["days"],
  now: number,
  timeZone: string,
): WeatherDay | null {
  const date = dayIn(timeZone, now);
  return days.find((day) => day.date === date) ?? null;
}

/** The whole days after the one that holds `now`, at most `DAYS_SHOWN`. */
export function daysAhead(
  days: Weather["days"],
  now: number,
  timeZone: string,
): WeatherDay[] {
  const date = dayIn(timeZone, now);
  // Dates are ISO, so later days sort after earlier ones as text.
  return days.filter((day) => day.date > date).slice(0, DAYS_SHOWN);
}

/**
 * How far below the top of the strip a temperature's label sits, in layout
 * points: the warmest hour is at the top and the coldest `span` below it.
 * Hours that are equally warm share a row in the middle.
 */
export function temperatureTop(
  values: readonly number[],
  value: number,
  span: number,
): number {
  const warmest = Math.max(...values);
  const coldest = Math.min(...values);
  if (!(warmest > coldest)) return span / 2;
  return (span * (warmest - value)) / (warmest - coldest);
}

/**
 * How far the sun has come from sunrise to sunset, from 0 to 1. Null while
 * it is down, before sunrise and from sunset on, and when the times make no
 * sense: the page then draws no sun.
 */
export function sunPlace(
  now: number,
  sunrise: string,
  sunset: string,
): number | null {
  const rise = Date.parse(sunrise);
  const set = Date.parse(sunset);
  if (!(set > rise) || now < rise || now >= set) return null;
  return (now - rise) / (set - rise);
}

/**
 * Where each day's low-to-high range lies on one track, in percent of the
 * scale all the shown days share: from the coldest low to the warmest high.
 * A day with no range of its own is a mark, and days that are all as warm
 * share a scale of no width: each is a mark in the middle.
 */
export function sharedRanges(
  days: readonly Pick<WeatherDay, "low_c" | "high_c">[],
): { left: number; width: number }[] {
  const coldest = Math.min(...days.map((day) => day.low_c));
  const warmest = Math.max(...days.map((day) => day.high_c));
  const span = warmest - coldest;
  if (!(span > 0)) {
    return days.map(() => ({ left: 50, width: 0 }));
  }
  return days.map((day) => {
    const left = onTrack((day.low_c - coldest) / span);
    const width = onTrack((day.high_c - day.low_c) / span);
    return { left, width: Math.min(width, 100 - left) };
  });
}

/** A share of the scale as a place on the track, in percent and kept from 0 to 100. */
const onTrack = (share: number) => Math.round(clamp(share) * 1e4) / 100;
const clamp = (share: number) => Math.min(Math.max(share, 0), 1);

const clocks = new Map<string, Intl.DateTimeFormat>();
/** A clock time of the day in `timeZone`, by 24 hours: 06:08, and 00:08 for the first hour. */
export function clockIn(locale: string, timeZone: string, at: number): string {
  const key = `${locale}\n${timeZone}`;
  let clock = clocks.get(key);
  if (!clock) {
    clock = new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(key, clock);
  }
  return clock.format(at);
}

const weekdays = new Map<string, Intl.DateTimeFormat>();
/**
 * The day of the week of a calendar day of the forecast (`2026-12-28`). A
 * date on the calendar has one weekday everywhere, so no zone is asked.
 */
export function weekdayIn(locale: string, date: string): string {
  let weekday = weekdays.get(locale);
  if (!weekday) {
    weekday = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      timeZone: "UTC",
    });
    weekdays.set(locale, weekday);
  }
  return weekday.format(Date.parse(`${date}T00:00:00Z`));
}

const percents = new Map<string, Intl.NumberFormat>();
/** A share of a hundred (0.74) as the locale writes a percentage: 74%, or 74 % where it puts a space. */
export function percentIn(locale: string, share: number): string {
  let percent = percents.get(locale);
  if (!percent) {
    percent = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 0,
    });
    percents.set(locale, percent);
  }
  return percent.format(share);
}
