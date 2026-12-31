import { describe, expect, it } from "vitest";

import {
  conditionOf,
  labelsChance,
  needsSunNote,
  nextHours,
  nextRain,
  pictureOf,
  presentHour,
  rainIsLikely,
  rounded,
  uvLevel,
  type WeatherHour,
  windName,
} from "./weather";

/**
 * Failure classes served: an hour that is over shown as the present one, rain
 * that ends an hour too early, "likely" said of a chance below 50%, and words
 * for a weather code nobody knows.
 */

const HOUR = 3_600_000;
/** An instant by the island's clock (UTC-3 all year). */
const belem = (day: number, time: string) =>
  Date.parse(`2026-12-${day}T${time}-03:00`);

/** Hours from 14:00 on the 27th in Belem, one for each chance of rain. */
const hours = (...chances: number[]): WeatherHour[] =>
  chances.map((rain_chance, i) => ({
    at: new Date(belem(27, "14:00:00") + i * HOUR).toISOString(),
    local_time: `${String((14 + i) % 24).padStart(2, "0")}:00`,
    temp_c: 30,
    feels_c: 34,
    humidity: 74,
    wind_kmh: 14,
    wind_deg: 90,
    code: 2,
    rain_chance,
    uv: 5,
    is_day: true,
  }));
const dry = (count: number) => Array.from({ length: count }, () => 10);
const times = (list: WeatherHour[]) => list.map((hour) => hour.local_time);
const NOW = belem(27, "14:20:00");

describe("the present hour", () => {
  const day = hours(...dry(25));

  it.each([
    ["at its first instant", belem(27, "14:00:00"), "14:00"],
    ["at its last instant", belem(27, "14:59:59.999"), "14:00"],
    ["when the hour changes", belem(27, "15:00:00"), "15:00"],
    ["just before midnight in Belem", belem(27, "23:59:59.999"), "23:00"],
    ["at midnight in Belem", belem(28, "00:00:00"), "00:00"],
    // Midnight UTC is 21:00 on the island: nothing special.
    ["at midnight elsewhere", Date.parse("2026-12-28T00:00:00Z"), "21:00"],
  ])("%s", (_, now, expected) => {
    expect(presentHour(day, now)?.local_time).toBe(expected);
  });

  it("is unknown outside the forecast, never the nearest one", () => {
    const held = { first: day[0], last: day[24] };
    expect(presentHour(day, Date.parse(held.first!.at))).toBe(held.first);
    expect(presentHour(day, Date.parse(held.last!.at))).toBe(held.last);
    expect(presentHour(day, belem(27, "13:59:59.999"))).toBeNull();
    expect(presentHour(day, belem(28, "15:00:00"))).toBeNull();
  });
});

describe("the next hours", () => {
  it("begin after the present one and move on with it", () => {
    const day = hours(...dry(25));
    expect(times(nextHours(day, NOW, 5))).toEqual([
      "15:00",
      "16:00",
      "17:00",
      "18:00",
      "19:00",
    ]);
    expect(times(nextHours(day, belem(27, "15:00:00"), 2))).toEqual([
      "16:00",
      "17:00",
    ]);
    expect(times(nextHours(day, belem(27, "22:30:00"), 3))).toEqual([
      "23:00",
      "00:00",
      "01:00",
    ]);
  });

  it("are fewer when the forecast ends", () => {
    expect(times(nextHours(hours(...dry(3)), NOW, 7))).toEqual([
      "15:00",
      "16:00",
    ]);
  });
});

describe("numbers and words", () => {
  it.each([
    [30.4, 30],
    [30.5, 31],
    [-0.4, 0],
  ])("rounds %s to %s", (value, expected) => {
    // toBe tells 0 from -0, which would show as "-0".
    expect(rounded(value)).toBe(expected);
  });

  it.each([
    [0, "clear", "sun", "moon"],
    // WMO: 1 is mainly clear, 2 partly cloudy, 3 overcast.
    [1, "clear", "sun", "moon"],
    [2, "partly_cloudy", "sun-cloud", "moon-cloud"],
    [3, "cloudy", "cloud", "cloud"],
    [45, "fog", "fog", "fog"],
    [48, "fog", "fog", "fog"],
    [51, "rain", "rain", "rain"],
    [61, "rain", "rain", "rain"],
    [67, "rain", "rain", "rain"],
    [80, "rain", "rain", "rain"],
    [82, "rain", "rain", "rain"],
    [95, "thunder", "thunder", "thunder"],
    [99, "thunder", "thunder", "thunder"],
  ] as const)("code %s is %s", (code, condition, day, night) => {
    expect(conditionOf(code)).toBe(condition);
    expect(pictureOf(code, true)).toBe(day);
    expect(pictureOf(code, false)).toBe(night);
  });

  // 71 is snow: a real code, and one we have no words for.
  it.each([4, 42, 71, 90])(
    "code %s is unknown: no words and a neutral icon",
    (code) => {
      expect(conditionOf(code)).toBeNull();
      expect(pictureOf(code, true)).toBe("cloud");
      expect(pictureOf(code, false)).toBe("cloud");
    },
  );

  it.each([
    [0, "n"],
    [22, "n"],
    [23, "ne"],
    [45, "ne"],
    [90, "e"],
    [135, "se"],
    [180, "s"],
    [225, "sw"],
    [270, "w"],
    [315, "nw"],
    [337, "nw"],
    [338, "n"],
    [360, "n"],
  ])("wind from %s degrees is %s", (degrees, name) => {
    expect(windName(degrees)).toBe(name);
  });

  it.each([
    [0, "low", false],
    [2.9, "low", false],
    [3, "moderate", true],
    [5.9, "moderate", true],
    [6, "high", true],
    [8, "very_high", true],
    [11, "extreme", true],
  ])("UV %s is %s, sun-protection note: %s", (uv, level, note) => {
    expect(uvLevel(uv)).toBe(level);
    expect(needsSunNote(uv)).toBe(note);
  });

  it("calls rain likely from 50%, and labels a chance from 20%", () => {
    expect([0, 49, 50, 100].map(rainIsLikely)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect([0, 19, 20, 100].map(labelsChance)).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });
});

describe("the next rain", () => {
  it("runs to the END of its last hour: 16 and 17 end at 18", () => {
    expect(nextRain(hours(10, 20, 70, 60, 20, 10), NOW)).toEqual({
      kind: "later",
      from: belem(27, "16:00:00"),
      to: belem(27, "18:00:00"),
      chance: 70,
    });
  });

  it("begins at 50% and not at 49%", () => {
    expect(nextRain(hours(10, 49, 50, 49), NOW)).toEqual({
      kind: "later",
      from: belem(27, "16:00:00"),
      to: belem(27, "17:00:00"),
      chance: 50,
    });
    expect(nextRain(hours(10, 49, 49, 10), NOW)).toEqual({
      kind: "none",
      until: belem(27, "18:00:00"),
      chance: 49,
    });
  });

  it("is now when the present hour is likely", () => {
    expect(nextRain(hours(55, 80, 10, 90), NOW)).toEqual({
      kind: "now",
      until: belem(27, "16:00:00"),
      chance: 80,
    });
  });

  it("is the first run only, with that run's own chance", () => {
    expect(nextRain(hours(10, 60, 10, 95), NOW)).toMatchObject({
      kind: "later",
      to: belem(27, "16:00:00"),
      chance: 60,
    });
  });

  it("crosses midnight in Belem", () => {
    // 22:00 to 01:00 inclusive.
    const list = hours(...dry(8), 50, 70, 80, 60, ...dry(5));
    expect(nextRain(list, NOW)).toEqual({
      kind: "later",
      from: belem(27, "22:00:00"),
      to: belem(28, "02:00:00"),
      chance: 80,
    });
    expect(nextRain(list, belem(28, "00:10:00"))).toEqual({
      kind: "now",
      until: belem(28, "02:00:00"),
      chance: 80,
    });
  });

  it("forgets the hours that are over", () => {
    const list = hours(90, 60, 10, 10, 55, 10);
    // The 90% belonged to 14:00.
    expect(nextRain(list, belem(27, "15:10:00"))).toEqual({
      kind: "now",
      until: belem(27, "16:00:00"),
      chance: 60,
    });
    expect(nextRain(list, belem(27, "16:00:00"))).toMatchObject({
      kind: "later",
      from: belem(27, "18:00:00"),
      chance: 55,
    });
    expect(nextRain(list, belem(27, "19:00:00"))).toEqual({
      kind: "none",
      until: belem(27, "20:00:00"),
      chance: 10,
    });
  });

  it("looks no further than 24 h", () => {
    expect(nextRain(hours(...dry(26), 90), NOW)).toEqual({
      kind: "none",
      until: null,
      chance: 10,
    });
  });

  it("names no end for a run that goes on to the end of what it looks at", () => {
    const wet = (count: number) => Array.from({ length: count }, () => 60);
    expect(nextRain(hours(...wet(25)), NOW)).toEqual({
      kind: "now",
      until: null,
      chance: 60,
    });
    expect(nextRain(hours(...dry(23), ...wet(5)), NOW)).toEqual({
      kind: "later",
      from: belem(28, "13:00:00"),
      to: null,
      chance: 60,
    });
    // One dry hour after it, and the end is known.
    expect(nextRain(hours(...wet(24), 10), NOW)).toMatchObject({
      until: belem(28, "14:00:00"),
    });
  });

  it("says until when it is dry if the forecast holds less than 24 h", () => {
    const day = hours(...dry(25));
    expect(nextRain(day, belem(27, "15:00:00"))).toMatchObject({ until: null });
    // Three hours later the held answer covers 21 h and 50 min.
    expect(nextRain(day, belem(27, "17:10:00"))).toEqual({
      kind: "none",
      until: belem(28, "15:00:00"),
      chance: 10,
    });
  });

  it("says nothing, not 'no rain', without a present hour", () => {
    expect(nextRain(hours(10), NOW)).toEqual({
      kind: "none",
      until: belem(27, "15:00:00"),
      chance: 10,
    });
    expect(nextRain(hours(10), belem(27, "15:00:00"))).toBeNull();
    expect(nextRain([], NOW)).toBeNull();
  });
});
