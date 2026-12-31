import { afterAll, describe, expect, it } from "vitest";

import {
  clockIn,
  daysAhead,
  DAYS_SHOWN,
  HOUR_COLUMNS,
  percentIn,
  sharedRanges,
  sunPlace,
  temperatureTop,
  today,
  weekdayIn,
} from "./weather-view";
import type { WeatherDay } from "./weather";

/**
 * What the weather page works out from a forecast (issue #228). Failure
 * classes served: a day or an hour taken from the phone's zone, a division by
 * zero on equal temperatures, ranges that each have a scale of their own, and
 * a sun drawn after sunset.
 */

const ORIGINAL_TZ = process.env.TZ;
// The device is not on the island: nothing here may depend on it.
process.env.TZ = "America/Los_Angeles";
afterAll(() => {
  process.env.TZ = ORIGINAL_TZ;
});

const ZONE = "America/Belem";
/** 14:20 on the island (UTC-3 all year). */
const NOW = Date.parse("2026-12-27T17:20:00Z");
/** 23:20 on the island. */
const NIGHT = Date.parse("2026-12-28T02:20:00Z");
/** 00:10 on the island on the 28th. */
const PAST_MIDNIGHT = Date.parse("2026-12-28T03:10:00Z");
const day = (date: string, low: number, high: number): WeatherDay => ({
  date,
  low_c: low,
  high_c: high,
  rain_chance: 10,
  code: 1,
  sunrise: `${date}T09:08:00.000Z`,
  sunset: `${date}T21:20:00.000Z`,
});

describe("the day that holds now", () => {
  const days = [day("2026-12-26", 25, 30), day("2026-12-27", 24, 32)];

  it.each([
    ["afternoon", NOW, "2026-12-27"],
    ["before midnight", NIGHT, "2026-12-27"],
    // 20:10 on the 27th in Los Angeles and 02:20 on the 28th in UTC.
    ["after midnight on the island", PAST_MIDNIGHT, undefined],
  ])("is by the island's calendar, %s", (_, now, date) => {
    expect(today(days, now, ZONE)?.date).toBe(date);
  });
});

describe("the days the page lists", () => {
  const dates = (list: WeatherDay[]) => list.map(({ date }) => date);

  it("begin tomorrow and stop at five", () => {
    const days = [
      day("2026-12-27", 24, 32),
      day("2026-12-28", 25, 31),
      day("2026-12-29", 24, 33),
      day("2026-12-30", 23, 29),
      day("2026-12-31", 24, 30),
      day("2027-01-01", 25, 31),
    ];
    expect(DAYS_SHOWN).toBe(5);
    expect(dates(daysAhead(days, NOW, ZONE))).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
    // Midnight on the island is still the 27th in Los Angeles.
    expect(dates(daysAhead(days, NIGHT, ZONE))[0]).toBe("2026-12-28");
    expect(dates(daysAhead(days, PAST_MIDNIGHT, ZONE))).toEqual([
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  it("are fewer when the forecast runs out, and none once its last day has come", () => {
    const days = [day("2026-12-27", 24, 32), day("2026-12-28", 25, 31)];
    expect(dates(daysAhead(days, NOW, ZONE))).toEqual(["2026-12-28"]);
    expect(dates(daysAhead([days[1]!], NIGHT, ZONE))).toEqual(["2026-12-28"]);
    expect(daysAhead([days[1]!], PAST_MIDNIGHT, ZONE)).toEqual([]);
  });

  it("skip today when the forecast doesn't list it", () => {
    // The first entry is not always today.
    const days = [day("2026-12-27", 24, 32), day("2026-12-29", 25, 31)];
    expect(dates(daysAhead(days, NOW, ZONE))).toEqual(["2026-12-29"]);
  });
});

describe("where a temperature sits in the strip", () => {
  const temps = [31, 30, 29, 28, 29, 31, 32, 30];

  it("is highest for the warmest hour and lowest for the coldest", () => {
    expect(HOUR_COLUMNS).toBe(temps.length);
    const top = (temp: number) => temperatureTop(temps, temp, 52);
    expect(top(32)).toBe(0);
    expect(top(28)).toBe(52);
    expect(top(31)).toBeCloseTo(13, 5);
    expect(top(29)).toBeCloseTo(39, 5);
    // Higher is a smaller distance from the top.
    for (const a of temps)
      for (const b of temps) expect(top(a) <= top(b)).toBe(a >= b);
  });

  it("is one row for hours that are equally warm, without dividing by zero", () => {
    for (const temp of [25, 26, 27]) {
      const top = temperatureTop([temp, temp, temp, temp], temp, 52);
      expect(Number.isFinite(top)).toBe(true);
      expect(top).toBe(26);
    }
  });
});

describe("the sun on its arc", () => {
  const sunrise = "2026-12-27T09:08:00.000Z";
  const sunset = "2026-12-27T21:20:00.000Z";

  it("has come as far by the island's clock, whatever the phone's", () => {
    expect(sunPlace(NOW, sunrise, sunset)).toBeCloseTo(0.672, 3);
  });

  it("is at the start of the arc at sunrise, and at its end just before sunset", () => {
    expect(sunPlace(Date.parse(sunrise), sunrise, sunset)).toBe(0);
    expect(
      sunPlace(Date.parse("2026-12-27T21:19:59.999Z"), sunrise, sunset),
    ).toBeCloseTo(1, 3);
  });

  it.each([
    ["before sunrise", "2026-12-27T09:07:59.999Z"],
    // 02:20 UTC is 3 p.m. in Los Angeles, with the sun up there.
    [
      "at night on the island, the afternoon before in Los Angeles",
      "2026-12-28T02:20:00.000Z",
    ],
    ["at sunset", sunset],
    ["before any sunrise", "2026-12-26T12:00:00.000Z"],
  ])("is off the arc %s", (_, at) => {
    expect(sunPlace(Date.parse(at), sunrise, sunset)).toBeNull();
  });

  it("is off the arc when the times make no sense", () => {
    expect(sunPlace(NOW, sunrise, sunrise)).toBeNull();
    expect(sunPlace(NOW, sunset, sunrise)).toBeNull();
    expect(sunPlace(NOW, "not a time", sunset)).toBeNull();
  });
});

describe("the range of each day on the scale they share", () => {
  it("puts low and high between the coldest low and the warmest high", () => {
    const spans = [
      [25, 31],
      [24, 33],
      [23, 29],
      [24, 30],
      [25, 31],
    ].map(([low, high]) => day("2026-12-28", low!, high!));
    expect(sharedRanges(spans)).toEqual([
      { left: 20, width: 60 },
      { left: 10, width: 90 },
      { left: 0, width: 60 },
      { left: 10, width: 60 },
      { left: 20, width: 60 },
    ]);
  });

  it("is a mark in the middle for days that are all as warm", () => {
    const flat = [day("2026-12-28", 25, 25), day("2026-12-29", 25, 25)];
    for (const { left, width } of sharedRanges(flat)) {
      expect(Number.isFinite(left) && Number.isFinite(width)).toBe(true);
      expect(left).toBe(50);
      expect(width).toBe(0);
    }
  });

  it("draws a day with no range as a mark, and never outside the track", () => {
    const mixed = [day("2026-12-28", 25, 25), day("2026-12-29", 20, 30)];
    expect(sharedRanges(mixed)).toEqual([
      { left: 50, width: 0 },
      { left: 0, width: 100 },
    ]);
    // An answer with a low above its high, or outside the others.
    const odd = [day("2026-12-28", 30, 20), day("2026-12-29", 20, 25)];
    for (const { left, width } of sharedRanges(odd)) {
      expect(left).toBeGreaterThanOrEqual(0);
      expect(width).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(100);
    }
    expect(sharedRanges([])).toEqual([]);
  });
});

describe("times and numbers as the page writes them", () => {
  it.each([
    ["en", "06:08"],
    ["pt-BR", "06:08"],
    ["de", "06:08"],
  ])("gives a clock time of the island in %s, by 24 hours", (locale, time) => {
    // 06:08 on the island is 22:08 the day before in Los Angeles.
    expect(clockIn(locale, ZONE, Date.parse("2026-12-27T09:08:00Z"))).toBe(
      time,
    );
    // Midnight is the first hour, never the 24th.
    expect(clockIn(locale, ZONE, Date.parse("2026-12-28T03:08:00Z"))).toBe(
      "00:08",
    );
  });

  it.each([
    ["en", "Monday"],
    ["pt-BR", "segunda-feira"],
    ["de", "Montag"],
  ])("names the weekday of the calendar day in %s", (locale, name) => {
    expect(weekdayIn(locale, "2026-12-28")).toBe(name);
    // The 28th on the island is still the 27th in Los Angeles.
    expect(weekdayIn(locale, "2026-12-27")).not.toBe(name);
    expect(weekdayIn(locale, "2027-01-01")).toBe(
      new Intl.DateTimeFormat(locale, {
        weekday: "long",
        timeZone: "UTC",
      }).format(new Date("2027-01-01T15:00:00Z")),
    );
  });

  it.each([
    ["en", "74%"],
    ["pt-BR", "74%"],
  ])(
    "writes a share of a hundred as the locale does, in %s",
    (locale, text) => {
      expect(percentIn(locale, 0.74)).toBe(text);
      expect(percentIn("fr", 0.74)).toMatch(/^74\s%$/);
      expect(percentIn("de", 0.705)).toMatch(/^71\s%$/);
      expect(percentIn(locale, 0)).toBe("0%");
      expect(percentIn(locale, 1)).toBe("100%");
    },
  );
});
