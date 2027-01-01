import { resolveContent, UI_LOCALES, type Locale } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing";
import type { WeatherData } from "@guia-la/contracts";
import type { Page, TestInfo } from "@playwright/test";

import en from "../src/i18n/locales/en.json";

/** Every UI locale, from the one list that owns it. */
export { UI_LOCALES };

/** Copy the journeys assert on comes from the catalog, never retyped here. */
export const copy = en;

const places = loadFixture("cotijuba", "places");
const destination = loadFixture("cotijuba", "destination");

/** Fixture places with the content the given locale renders (with fallback). */
export function placesFor(locale: Locale) {
  return places.map((place) => ({
    slug: place.slug,
    verifiedAt: place.verifiedAt,
    content: resolveContent(place, locale, destination.defaultLocale),
  }));
}

/** Time-to-useful budget when the backend is down (spec 05-4). */
export const BACKEND_DOWN_BUDGET_MS = 5_000;

/**
 * Answer the weather request with an invented forecast made just now, for the
 * runs that have no API. The first hour is 31 degrees, and three hours of sure
 * rain put the widest numbers side by side.
 */
export async function serveWeather(
  page: Page,
  temp = 31,
  at?: number,
): Promise<void> {
  await page.context().route("**/v1/destinations/*/weather", (route) => {
    const now = at ?? Date.now();
    const HOUR = 3_600_000;
    const iso = (ms: number) => new Date(ms).toISOString();
    // Belem is UTC-3 all year.
    const local = (ms: number) => iso(ms - 3 * HOUR);
    const first = Math.floor(now / HOUR) * HOUR;
    const data: WeatherData = {
      data_available: true,
      timezone: "America/Belem",
      local_date: local(now).slice(0, 10),
      source: {
        name: "Synthetic weather",
        url: "https://example.invalid/weather",
        license: "CC0 1.0",
        license_url: "https://example.invalid/license",
      },
      fetched_at: iso(now),
      expires_at: iso(now + 3 * HOUR),
      hours: Array.from({ length: 25 }, (_, n) => ({
        at: iso(first + n * HOUR),
        local_time: local(first + n * HOUR).slice(11, 16),
        temp_c: temp - (n % 8),
        feels_c: 36 - (n % 8),
        humidity: 74,
        wind_kmh: 14,
        wind_deg: 90,
        code: n < 3 ? 80 : 2,
        rain_chance: n < 3 ? 100 : 10,
        uv: 6,
        is_day: true,
      })),
      days: Array.from({ length: 6 }, (_, n) => {
        const date = local(now + n * 24 * HOUR).slice(0, 10);
        return {
          date,
          high_c: 32,
          low_c: 24,
          rain_chance: 70,
          code: 80,
          sunrise: `${date}T09:08:00.000Z`,
          sunset: `${date}T21:20:00.000Z`,
        };
      }),
    };
    return route.fulfill({
      json: {
        data,
        meta: {
          destination: "cotijuba",
          locale: "pt-BR",
          fallback: false,
          generated_at: iso(now),
          source: "d1",
          valid_until: iso(now + HOUR),
          cache: "public-short",
        },
      },
    });
  });
}

/**
 * After a failed journey, print where the page was and what it showed: the
 * CI log then explains the failure without the report artifact.
 */
export async function logPageOnFailure(
  { page }: { page: Page },
  info: TestInfo,
): Promise<void> {
  if (info.status === info.expectedStatus) return;
  const shown = await page
    .locator("body")
    .ariaSnapshot({ timeout: 5_000 })
    .catch((error: unknown) => String(error));
  console.log(
    `page at failure: ${page.url()}\n${shown === "" ? "(blank page)" : shown}`,
  );
}
