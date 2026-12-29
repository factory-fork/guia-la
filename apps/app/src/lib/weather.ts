import type { WeatherData } from "@guia-la/contracts";

import { hourIn } from "@/lib/river-day";

/**
 * What the pages say about a forecast (issue #228). Pure: the caller passes
 * the server's time.
 */

/** A forecast that may be shown. */
export type Weather = Extract<WeatherData, { data_available: true }>;
export type WeatherHour = Weather["hours"][number];
export type WeatherDay = Weather["days"][number];

export type Condition =
  "clear" | "partly_cloudy" | "cloudy" | "fog" | "rain" | "thunder";
/** Our drawings, by the name after `weather-` in assets/art. */
export type WeatherPicture =
  | "sun"
  | "sun-cloud"
  | "cloud"
  | "fog"
  | "rain"
  | "thunder"
  | "moon"
  | "moon-cloud";
/** Where the wind comes from. */
export type WindName = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export type UvLevel = "low" | "moderate" | "high" | "very_high" | "extreme";

/**
 * The next likely rain. Instants are in milliseconds, and the end is when the
 * last rainy hour ENDS. `chance` is the highest of the hours it speaks of.
 */
export type Rain =
  | { kind: "now"; until: number; chance: number }
  | { kind: "later"; from: number; to: number; chance: number }
  | { kind: "none"; chance: number };

const HOUR_MS = 3_600_000;
/** "The next rain" looks this far ahead. */
const RAIN_AHEAD_MS = 24 * HOUR_MS;
/** From this chance up we call rain likely. */
const LIKELY = 50;
/** From this chance up the strip of hours writes the number. */
const LABELLED = 20;

/** Where the hour that holds `now` is in the list, or -1. */
const presentIndex = (hours: readonly WeatherHour[], now: number) =>
  hours.findIndex(({ at }) => {
    const start = Date.parse(at);
    return start <= now && now < start + HOUR_MS;
  });

/** The hour that holds `now`, or null when the forecast doesn't reach it. */
export function presentHour(
  hours: readonly WeatherHour[],
  now: number,
): WeatherHour | null {
  return hours[presentIndex(hours, now)] ?? null;
}

/** Up to `count` hours after the present one. */
export function nextHours(
  hours: readonly WeatherHour[],
  now: number,
  count: number,
): WeatherHour[] {
  return hours.filter(({ at }) => Date.parse(at) > now).slice(0, count);
}

/** A whole number, as the pages show it; never "-0". */
export const rounded = (value: number): number => Math.round(value) + 0;

/** The WMO codes we have words for. Snow and the rest have none. */
const CODES: Record<Condition, readonly number[]> = {
  clear: [0, 1],
  partly_cloudy: [2],
  cloudy: [3],
  fog: [45, 48],
  rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82],
  thunder: [95, 96, 99],
};
const CONDITIONS = new Map(
  (Object.keys(CODES) as Condition[]).flatMap((condition) =>
    CODES[condition].map((code) => [code, condition] as const),
  ),
);

/** A WMO code in our few words, or null when we have none for it. */
export const conditionOf = (code: number): Condition | null =>
  CONDITIONS.get(code) ?? null;

/** The drawing for a WMO code by day or by night. */
export function pictureOf(code: number, isDay: boolean): WeatherPicture {
  const condition = conditionOf(code);
  switch (condition) {
    case "clear":
      return isDay ? "sun" : "moon";
    case "partly_cloudy":
      return isDay ? "sun-cloud" : "moon-cloud";
    case "fog":
    case "rain":
    case "thunder":
      return condition;
    // A plain cloud is also the neutral picture for a code we don't know.
    default:
      return "cloud";
  }
}

const WINDS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export const windName = (degrees: number): WindName =>
  WINDS[Math.round(degrees / 45) % WINDS.length] ?? "n";

/** The levels of the WHO's UV index. */
export function uvLevel(uv: number): UvLevel {
  if (uv >= 11) return "extreme";
  if (uv >= 8) return "very_high";
  if (uv >= 6) return "high";
  return uv >= 3 ? "moderate" : "low";
}

/** Does this UV carry the sun-protection note? */
export const needsSunNote = (uv: number): boolean => uvLevel(uv) !== "low";

/** Is rain likely at this chance? */
export const rainIsLikely = (chance: number): boolean => chance >= LIKELY;

/** Does the strip of hours write this chance out? */
export const labelsChance = (chance: number): boolean => chance >= LABELLED;

/** The first likely rain in the next 24 h; null without a present hour. */
export function nextRain(
  hours: readonly WeatherHour[],
  now: number,
): Rain | null {
  const present = presentIndex(hours, now);
  if (present < 0) return null;
  const ahead = hours
    .slice(present)
    .filter(({ at }) => Date.parse(at) < now + RAIN_AHEAD_MS);
  const highest = (list: readonly WeatherHour[]) =>
    Math.max(...list.map((hour) => hour.rain_chance));

  const first = ahead.findIndex((hour) => rainIsLikely(hour.rain_chance));
  const start = ahead[first];
  if (!start) return { kind: "none", chance: highest(ahead) };
  const dry = ahead.findIndex(
    (hour, i) => i > first && !rainIsLikely(hour.rain_chance),
  );
  const run = ahead.slice(first, dry < 0 ? undefined : dry);
  const from = Date.parse(start.at);
  const to = Date.parse((run.at(-1) ?? start).at) + HOUR_MS;
  const chance = highest(run);
  return first === 0
    ? { kind: "now", until: to, chance }
    : { kind: "later", from, to, chance };
}

/** The one sentence on the next rain, in the words of `t`. */
export function rainText(
  rain: Rain,
  timeZone: string,
  t: (key: string, options?: Record<string, string | number>) => string,
): string {
  const hour = (at: number) =>
    t("weather.hour", { hour: hourIn(timeZone, at) });
  switch (rain.kind) {
    case "now":
      return t("weather.rain.now", { until: hour(rain.until) });
    case "later":
      return t("weather.rain.later", {
        from: hour(rain.from),
        to: hour(rain.to),
      });
    case "none":
      return t("weather.rain.none");
  }
}
