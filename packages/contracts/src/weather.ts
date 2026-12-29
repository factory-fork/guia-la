import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

export const weatherParamsSchema = z.strictObject({ slug: slugSchema });

/**
 * No query keys at all, as for the tides: the hour and the local day come from
 * the server clock and the destination's zone.
 */
export const weatherQuerySchema = z.strictObject({});

const percent = z.number().int().min(0).max(100);
/** A WMO weather code. */
const weatherCode = z.number().int().min(0).max(99);

/** Who made the forecast, and the link and license to show beside it. */
export const weatherSourceSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url(),
  license: z.string().min(1),
  license_url: z.url(),
});

/** One hour of forecast: the values of the hour that STARTS at `at`. */
export const weatherHourSchema = z.strictObject({
  at: z.iso.datetime(),
  /** The same instant as a wall time in the destination's zone. */
  local_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  temp_c: z.number(),
  feels_c: z.number(),
  humidity: percent,
  wind_kmh: z.number().min(0),
  /** Where the wind comes FROM, in degrees: 0 and 360 are north. */
  wind_deg: z.number().int().min(0).max(360),
  code: weatherCode,
  rain_chance: percent,
  uv: z.number().min(0),
  /** Whether the sun is up for most of the hour. */
  is_day: z.boolean(),
});

export const weatherDaySchema = z.strictObject({
  /** A calendar day in the destination's zone. */
  date: z.iso.date(),
  /** The extremes of all the day's hours, those already gone included. */
  high_c: z.number(),
  low_c: z.number(),
  /** The highest chance of any hour of the day. */
  rain_chance: percent,
  /** A rain code only when rain is likely (50% or more) in some hour. */
  code: weatherCode,
  sunrise: z.iso.datetime(),
  sunset: z.iso.datetime(),
});

/**
 * Honest states, as for the tides. The unavailable payload never carries a
 * number: an old forecast is not shown as a current one. The numbers are the
 * source's own; the pages round them.
 */
export const weatherDataSchema = z.discriminatedUnion("data_available", [
  z.strictObject({
    data_available: z.literal(true),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    source: weatherSourceSchema,
    fetched_at: z.iso.datetime(),
    /** The last instant this forecast may be shown at. */
    expires_at: z.iso.datetime(),
    /** The current hour and up to 24 after it, without gaps. */
    hours: z.array(weatherHourSchema).min(1).max(25),
    /**
     * Today and the next 5 days, without the days whose hours are incomplete:
     * the first entry is not always today.
     */
    days: z.array(weatherDaySchema).max(6),
  }),
  z.strictObject({
    data_available: z.literal(false),
    reason: z.enum(["no_forecast", "stale", "provider_failed", "invalid"]),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    /** The last successful fetch, when one is recorded. */
    last_good_fetch_at: z.iso.datetime().nullable(),
  }),
]);
export type WeatherData = z.infer<typeof weatherDataSchema>;

export const weatherResponseSchema = successEnvelopeSchema(weatherDataSchema);
