import type { WeatherData } from "@guia-la/contracts";

/**
 * What the pages say about a forecast (issue #228). Pure: the caller passes
 * the server's time. Stubs for now: the tests beside this file say what each
 * one must do.
 */

/** A forecast that may be shown. */
export type Weather = Extract<WeatherData, { data_available: true }>;
export type WeatherHour = Weather["hours"][number];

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

type Stub<Args extends unknown[], Result> = (...args: Args) => Result;

/** The hour that holds `now`, or null when the forecast doesn't reach it. */
export const presentHour: Stub<
  [hours: readonly WeatherHour[], now: number],
  WeatherHour | null
> = () => null;

/** Up to `count` hours after the present one. */
export const nextHours: Stub<
  [hours: readonly WeatherHour[], now: number, count: number],
  WeatherHour[]
> = () => [];

/** A whole number, as the pages show it. */
export const rounded: Stub<[value: number], number> = () => Number.NaN;

/** A WMO code in our few words, or null when we have none for it. */
export const conditionOf: Stub<[code: number], Condition | null> = () => null;

/** The drawing for a WMO code by day or by night. */
export const pictureOf: Stub<
  [code: number, isDay: boolean],
  WeatherPicture
> = () => "fog";

export const windName: Stub<[degrees: number], WindName> = () => "n";

export const uvLevel: Stub<[uv: number], UvLevel> = () => "low";

/** Does this UV carry the sun-protection note? */
export const needsSunNote: Stub<[uv: number], boolean> = () => false;

/** Is rain likely at this chance? */
export const rainIsLikely: Stub<[chance: number], boolean> = () => false;

/** Does the strip of hours write this chance out? */
export const labelsChance: Stub<[chance: number], boolean> = () => false;

/** The first likely rain in the next 24 h; null without a present hour. */
export const nextRain: Stub<
  [hours: readonly WeatherHour[], now: number],
  Rain | null
> = () => null;

/** The one sentence on the next rain, in the words of `t`. */
export const rainText: Stub<
  [
    rain: Rain,
    timeZone: string,
    t: (key: string, options?: Record<string, string | number>) => string,
  ],
  string
> = () => "";
