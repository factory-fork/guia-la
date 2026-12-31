// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_LOCALES, type Locale } from "@guia-la/core";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import type { Weather } from "@/lib/weather";

/**
 * Failure class served: weather without the credit its license asks for, or
 * with the time of the phone's zone.
 */

vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

const { WeatherSource } = await import("./weather-source");

const OPEN_METEO: Weather["source"] = {
  name: "Open-Meteo",
  url: "https://open-meteo.com/",
  license: "CC BY 4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
};
const weather = (source = OPEN_METEO): Weather => ({
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-27",
  source,
  // 23:05 the day before on the island; the tests run in UTC.
  fetched_at: "2026-12-27T02:05:00.000Z",
  expires_at: "2026-12-27T05:05:00.000Z",
  hours: [],
  days: [],
});

let handle: ReturnType<typeof renderWithTheme> | undefined;
const show = (locale: Locale, source?: Weather["source"]) => {
  handle = renderWithTheme(
    <LocaleProvider locale={locale}>
      <WeatherSource weather={weather(source)} />
    </LocaleProvider>,
  );
  return handle.container;
};
const links = (root: HTMLElement) =>
  [...root.querySelectorAll("a")].map((a) => [
    a.getAttribute("href"),
    a.textContent,
  ]);
afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

describe("WeatherSource", () => {
  it.each(UI_LOCALES)(
    "credits the source, its license and our rounding in %s",
    (locale) => {
      const page = show(locale);
      expect(links(page)).toEqual([
        [OPEN_METEO.url, expect.stringContaining("Open-Meteo")],
        [OPEN_METEO.license_url, expect.stringContaining("CC BY 4.0")],
      ]);
      expect(page.textContent).toContain(createT(locale)("weather.rounded"));
      expect(page.textContent).toContain(createT(locale)("weather.area"));
    },
  );

  it.each(UI_LOCALES)(
    "gives the forecast's time on the island in %s",
    (locale) => {
      const text = show(locale).textContent;
      expect(text).toContain("23:05");
      expect(text).not.toContain("02:05");
    },
  );

  it("names whoever the answer names", () => {
    const page = show("en", {
      name: "Another service",
      url: "https://example.org/weather",
      license: "CC0 1.0",
      license_url: "https://example.org/license",
    });
    expect(links(page)).toEqual([
      [
        "https://example.org/weather",
        expect.stringContaining("Another service"),
      ],
      ["https://example.org/license", expect.stringContaining("CC0 1.0")],
    ]);
    expect(page.textContent).not.toContain("Open-Meteo");
    expect(page.textContent).not.toContain("CC BY");
  });
});
