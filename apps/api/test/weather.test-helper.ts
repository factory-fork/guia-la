// TEST-ONLY: forecasts in the stored shape (weatherPayloadSchema), hour by
// hour from a local midnight. Belem and the second test destination
// (America/Sao_Paulo) are both UTC-3 on the dates the tests use.
import type { WeatherPayload } from "@guia-la/db";

export type Hour = WeatherPayload["hours"][number];
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** A UTC-3 wall time, "2026-12-06T09:00", as an instant. */
export const local = (wall: string): Date => new Date(wall + "-03:00");

/**
 * What one real fetch stores: 7 days from `first`, without the last hour (the
 * adapter drops it), so the 7th day is one hour short. The n-th day is coldest
 * at 05:00 (20 + n) and hottest at 14:00 (30 + n): each day's high and low say
 * which day they came from. `edit` changes an hour, named by its wall time.
 */
export function forecast(
  first: string,
  edit: (wall: string) => Partial<Hour> = () => ({}),
  hours = 7 * 24 - 1,
): WeatherPayload {
  const start = local(first + "T00:00").getTime();
  return {
    hours: Array.from({ length: hours }, (_, i) => {
      const at = start + i * HOUR_MS;
      const wall = new Date(at - 3 * HOUR_MS).toISOString().slice(0, 16);
      const day = Math.floor(i / 24);
      const clock = i % 24;
      return {
        at,
        temp_c: clock === 5 ? 20 + day : clock === 14 ? 30 + day : 26.4,
        feels_c: 29.7,
        humidity: 81,
        wind_kmh: 12.6,
        wind_deg: 95,
        code: 2,
        rain_chance: 10,
        uv: 3.35,
        ...edit(wall),
      };
    }),
    days: Array.from({ length: 7 }, (_, n) => {
      const midnight = start + n * DAY_MS;
      return {
        date: new Date(midnight).toISOString().slice(0, 10),
        // 06:08 and 18:20.
        sunrise: midnight + 6 * HOUR_MS + 8 * 60_000,
        sunset: midnight + 18 * HOUR_MS + 20 * 60_000,
      };
    }),
  };
}
