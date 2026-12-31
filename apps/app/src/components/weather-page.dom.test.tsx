// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactNode } from "react";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ApiResult } from "@guia-la/api-client";
import { UI_LOCALES, type Locale } from "@guia-la/core";
import type { WeatherData } from "@guia-la/contracts";
import { ThemeProvider } from "@guia-la/ui";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";
import {
  destinationOgImage,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";

/**
 * The weather page (issue #228), whole, with the API stood in. Failure classes
 * served: a page in another order than the brief, a second h1, times or day
 * names from the phone's zone or clock, a screen reader hearing none of an
 * hour, a stale forecast shown as current, a temperature in the unavailable
 * state, a sun at night, unequal range bars or a division by zero on equal
 * temperatures, rows too wide for a 320 px phone, and raw keys in one of the
 * six languages.
 */

const ORIGINAL_TZ = process.env.TZ;
// The device's zone is deliberately not Belem, and the fake phone clock is
// days away from the server's. Everything on the page must still be Belem.
process.env.TZ = "America/Los_Angeles";
afterAll(() => {
  process.env.TZ = ORIGINAL_TZ;
});

// Force reduced motion so the loading skeleton never pulses: the animation
// frames are irrelevant to the states under test and would make the fake
// clock walk hundreds of frames.
vi.hoisted(() => {
  window.matchMedia = ((query: string) => ({
    matches: /prefers-reduced-motion/.test(query),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

const harness = vi.hoisted(() => ({
  locale: "en" as Locale,
  weather: vi.fn(),
  time: vi.fn(),
  hasApi: true,
}));

vi.mock("@/data/api", () => ({
  hasApi: () => harness.hasApi,
  readWeather: () => harness.weather(),
  readServerTime: () => harness.time(),
}));

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: loadFixture("cotijuba", "destination"),
      categories: [],
      places: [],
    },
  }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});

vi.mock("expo-router", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({ href, children }: { href: string; children?: ReactNode }) =>
      createElement("a", { href }, children),
    useLocalSearchParams: () => ({ locale: harness.locale }),
    usePathname: () => `/${harness.locale}/weather`,
  };
});

const {
  default: Weather,
  generateMetadata,
  generateStaticParams,
} = await import("@/app/[locale]/weather");

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const ZONE = "America/Belem";
/** 14:20 on the island (17:20 UTC), whatever the phone thinks. */
const NOW = Date.parse("2026-12-27T17:20:00Z");
/** 23:20 on the island: after sunset. */
const NIGHT = Date.parse("2026-12-28T02:20:00Z");
/** The phone's clock, wrong by days. */
const PHONE_CLOCK = Date.parse("2027-01-03T03:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
/** An instant from the island's wall clock (UTC-3 all year). */
const belem = (day: number, hour: number, minute = 0) =>
  Date.UTC(2026, 11, day, hour + 3, minute);
const localDate = (offset: number) =>
  new Date(Date.UTC(2026, 11, 27 + offset, 12)).toISOString().slice(0, 10);

const SOURCE: Extract<WeatherData, { data_available: true }>["source"] = {
  name: "Open-Meteo",
  url: "https://open-meteo.com/",
  license: "CC BY 4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
};

/** The present hour's values, then the seven hours the strip shows. */
const TEMPS = [
  31, 30, 29, 28, 29, 31, 32, 30, 29, 28, 27, 27, 28, 29, 30, 31, 32, 32, 31,
  30, 29, 29, 30, 31, 32,
];
const CHANCES = [
  10, 10, 20, 45, 55, 70, 30, 15, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
  10, 10, 10, 10, 10, 10,
];
const DAY_SPANS = [
  { high: 32, low: 24, rain: 70, code: 61 },
  { high: 31, low: 25, rain: 30, code: 2 },
  { high: 33, low: 24, rain: 55, code: 61 },
  { high: 29, low: 23, rain: 10, code: 3 },
  { high: 30, low: 24, rain: 20, code: 2 },
  { high: 31, low: 25, rain: 40, code: 80 },
];

function weatherData(now = NOW): WeatherData {
  const hours = Array.from({ length: 25 }, (_, i) => {
    const hour = (14 + i) % 24;
    return {
      at: iso(belem(27, 14) + i * HOUR),
      local_time: `${String(hour).padStart(2, "0")}:00`,
      temp_c: TEMPS[i]!,
      feels_c: 36,
      humidity: 74,
      wind_kmh: 14,
      wind_deg: 90,
      code: 2,
      rain_chance: CHANCES[i]!,
      uv: 6,
      is_day: hour >= 6 && hour < 18,
    };
  });
  const days = DAY_SPANS.map((span, offset) => ({
    date: localDate(offset),
    high_c: span.high,
    low_c: span.low,
    rain_chance: span.rain,
    code: span.code,
    sunrise: iso(Date.parse("2026-12-27T09:08:00Z") + offset * DAY),
    sunset: iso(Date.parse("2026-12-27T21:20:00Z") + offset * DAY),
  }));
  return {
    data_available: true,
    timezone: ZONE,
    local_date: "2026-12-27",
    source: SOURCE,
    fetched_at: iso(now - 15 * MINUTE),
    expires_at: iso(now + 165 * MINUTE),
    hours,
    days,
  };
}

const meta = (now: number) => ({
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: iso(now),
  source: "d1",
  valid_until: null,
  cache: "public-short" as const,
});

function answer(data: WeatherData, now = NOW): ApiResult<WeatherData> {
  return { ok: true, data, meta: meta(now) };
}

const UNAVAILABLE: ApiResult<WeatherData> = answer({
  data_available: false,
  reason: "stale",
  timezone: ZONE,
  local_date: "2026-12-27",
  last_good_fetch_at: iso(NOW - 4 * HOUR),
});

const OFFLINE: ApiResult<WeatherData> = {
  ok: false,
  status: 0,
  error: {
    code: "internal_error",
    reason: "internal_error",
    message: "network error",
    requestId: "unknown",
  },
};

const BROKEN: [string, () => void][] = [
  [
    "the server has no forecast",
    () => harness.weather.mockResolvedValue(UNAVAILABLE),
  ],
  [
    "the read fails",
    () => harness.weather.mockRejectedValue(new Error("down")),
  ],
  ["the phone is offline", () => harness.weather.mockResolvedValue(OFFLINE)],
  [
    "the forecast has expired",
    () => {
      const expired = weatherData();
      if (expired.data_available) expired.expires_at = iso(NOW - 1);
      harness.weather.mockResolvedValue(answer(expired, NOW));
    },
  ],
];

let handle: ReturnType<typeof renderWithTheme> | undefined;

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function open(): Promise<HTMLElement> {
  handle = renderWithTheme(<Weather />);
  await settle();
  return handle.container;
}

/** The phone's signal goes or comes back on the open page. */
async function signal(online: boolean): Promise<void> {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  await act(async () => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
}

const byId = (root: ParentNode, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (root: ParentNode, selector: string) => [
  ...root.querySelectorAll<HTMLElement>(selector),
];
const follows = (before: Element, after: Element) =>
  Boolean(before.compareDocumentPosition(after) & 4);
const percent = (element: HTMLElement, property: "left" | "width") => {
  const raw = element.style.getPropertyValue(property);
  return raw === "" ? 0 : parseFloat(raw);
};
const retryButton = (root: HTMLElement) => {
  const t = createT(harness.locale);
  const labels = [t("weather.retry"), t("common.retry")];
  return (
    all(root, '[role="button"]').find((element) => {
      const text = (element.textContent ?? "").trim();
      return (
        labels.includes(text) ||
        labels.includes(element.getAttribute("aria-label") ?? "")
      );
    }) ?? null
  );
};
function expectHeader(page: HTMLElement, locale: Locale) {
  const t = createT(locale);
  const h1s = all(page, "h1");
  expect(h1s).toHaveLength(1);
  expect(h1s[0]?.textContent).toBe(t("weather.title"));
  const back = byId(page, "page-back");
  expect(back).not.toBeNull();
  expect(back?.closest("a")?.getAttribute("href")).toBe(`/${locale}`);
  expect(byId(page, "language-link")).not.toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "Date",
      "performance",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  vi.setSystemTime(PHONE_CLOCK);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  harness.locale = "en";
  harness.hasApi = true;
  harness.weather
    .mockReset()
    .mockImplementation(async () => answer(weatherData(), NOW));
  harness.time.mockReset().mockResolvedValue(NOW);
});

afterEach(() => {
  handle?.unmount();
  handle = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the weather page's metadata and route", () => {
  it("lists the six locales and gives each a title, description, og and hreflang", () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).not.toBe(ZONE);
    expect(generateStaticParams()).toEqual(
      UI_LOCALES.map((locale) => ({ locale })),
    );
    for (const locale of UI_LOCALES) {
      const t = createT(locale);
      const metadata = generateMetadata({}, { locale });
      expect(metadata.title).toContain(t("weather.title"));
      expect(metadata.description).toBeTypeOf("string");
      expect(metadata.description).not.toBe("");
      expect(metadata.description).not.toMatch(/\{\{|^(?:weather|meta)\./);
      expect(metadata.description).not.toMatch(/^[a-z]+\.[a-zA-Z.]+$/);
      expect(metadata.alternates?.languages).toEqual({
        ...Object.fromEntries(UI_LOCALES.map((l) => [l, `/${l}/weather`])),
        "x-default": "/pt-BR/weather",
      });
      expect(metadata.openGraph).toMatchObject({
        title: metadata.title,
        description: metadata.description,
        locale: ogLocale(locale),
        alternateLocale: ogAlternateLocales(locale),
        type: "website",
        images: [destinationOgImage],
      });
    }
  });
});

describe("the weather page with a forecast", () => {
  it("shows the sections in the drawing's order under one h1", async () => {
    const page = await open();
    const t = createT("en");
    expectHeader(page, "en");

    const sky = byId(page, "weather-sky");
    expect(sky).not.toBeNull();
    expect(sky!.textContent).toContain("31°");
    expect(sky!.textContent).toContain(t("weather.conditions.partly_cloudy"));
    expect(sky!.textContent).toContain(
      t("weather.highLow", { high: "32", low: "24" }),
    );

    const ids = [
      "weather-sky",
      "weather-rain",
      "weather-next-hours",
      "weather-tiles",
      "weather-sun-panel",
      "weather-days",
      "weather-source",
    ];
    const nodes = ids.map((id) => byId(page, id));
    expect(nodes.filter((node) => node === null)).toEqual([]);
    for (let i = 1; i < nodes.length; i += 1) {
      expect(follows(nodes[i - 1]!, nodes[i]!)).toBe(true);
    }

    const rain = byId(page, "weather-rain")!;
    expect(rain.textContent).toContain(
      t("weather.rain.later", {
        from: t("weather.hour", { hour: "18" }),
        to: t("weather.hour", { hour: "20" }),
      }),
    );
    expect(rain.textContent).toContain("70%");
  });

  it("shows eight hours from now, each with one spoken label and chance labels from 20%", async () => {
    const page = await open();
    const t = createT("en");
    const strip = byId(page, "weather-next-hours")!;
    const columns = Array.from({ length: 8 }, (_, i) =>
      byId(strip, `weather-hour-${i}`),
    );
    expect(columns.filter((column) => column === null)).toEqual([]);

    const hours = ["now", "15", "16", "17", "18", "19", "20", "21"];
    for (let i = 0; i < 8; i += 1) {
      const column = columns[i]!;
      const hour =
        i === 0 ? t("weather.now") : t("weather.hour", { hour: hours[i]! });
      const temperature = `${TEMPS[i]}°`;
      const chance = `${CHANCES[i]}%`;
      const label = column.getAttribute("aria-label") ?? "";
      expect(label).toContain(hour);
      expect(label).toContain(temperature);
      expect(label).toContain(chance);
      expect(column.querySelectorAll("[aria-label]")).toHaveLength(0);
      expect(column.textContent).toContain(hour);
      expect(column.textContent).toContain(temperature);
      if (CHANCES[i]! >= 20) {
        expect(column.textContent).toContain(chance);
      } else {
        expect(column.textContent).not.toContain(chance);
      }
      const bar = byId(column, `weather-hour-bar-${i}`);
      expect(bar).not.toBeNull();
      expect(parseFloat(bar!.style.height)).toBeCloseTo(CHANCES[i]!, 0);
    }
    const light = byId(strip, "weather-hour-bar-3")!;
    const dark = byId(strip, "weather-hour-bar-4")!;
    expect(getComputedStyle(light).backgroundColor).not.toBe(
      getComputedStyle(dark).backgroundColor,
    );
  });

  it("fits the eight columns at 320 px and spells out the long German labels", async () => {
    const page = await open();
    const grid = byId(page, "weather-hours-grid");
    expect(grid).not.toBeNull();
    const columns = all(grid!, '[data-testid^="weather-hour-"]').filter((el) =>
      /^weather-hour-\d$/.test(el.getAttribute("data-testid") ?? ""),
    );
    expect(columns).toHaveLength(8);
    for (const column of columns) {
      const style = getComputedStyle(column);
      expect(style.minWidth).toBe("0px");
      expect(Number(style.flexShrink)).toBe(1);
      expect(Number(style.flexGrow)).toBeGreaterThanOrEqual(1);
    }

    handle?.unmount();
    harness.locale = "de";
    const german = await open();
    const t = createT("de");
    expect(byId(german, "weather-hour-1")?.textContent).toContain(
      t("weather.hour", { hour: "15" }),
    );
    expect(byId(german, "weather-hour-7")?.textContent).toContain(
      t("weather.hour", { hour: "21" }),
    );
    expect(german.textContent).toContain("Donnerstag");
    expect(german.textContent).toContain(t("weather.windFrom.e"));
  });

  it("shows the four tiles, with the UV note only from index 3 up", async () => {
    const page = await open();
    const t = createT("en");
    const tiles = byId(page, "weather-tiles")!;
    const text = tiles.textContent;
    expect(text).toContain(t("weather.feels"));
    expect(text).toContain("36°");
    expect(text).toContain(t("weather.wind"));
    expect(text).toContain("14");
    expect(text).toContain(t("weather.windFrom.e"));
    expect(text).toContain(t("weather.sun"));
    expect(text).toContain(t("weather.uv.high"));
    expect(text).toContain(t("weather.uvNote"));
    expect(text).toContain(t("weather.humidity"));
    expect(text).toContain("74%");
    expect(text).not.toMatch(/normal na ilha/i);

    handle?.unmount();
    const low = weatherData();
    if (low.data_available) {
      low.hours[0] = { ...low.hours[0]!, uv: 2 };
    }
    harness.weather.mockResolvedValue(answer(low, NOW));
    const lowPage = await open();
    expect(byId(lowPage, "weather-tiles")!.textContent).not.toContain(
      t("weather.uvNote"),
    );
  });

  it("puts the sun at the server's present time on its arc, with sunrise and sunset", async () => {
    const page = await open();
    const t = createT("en");
    const panel = byId(page, "weather-sun-panel")!;
    expect(panel.textContent).toContain(
      t("weather.sunrise", { time: "06:08" }),
    );
    expect(panel.textContent).toContain(t("weather.sunset", { time: "18:20" }));
    const sun = byId(panel, "weather-sun");
    expect(sun).not.toBeNull();
    const sunrise = Date.parse("2026-12-27T09:08:00Z");
    const sunset = Date.parse("2026-12-27T21:20:00Z");
    const expected = ((NOW - sunrise) / (sunset - sunrise)) * 100;
    expect(percent(sun!, "left")).toBeCloseTo(expected, 0);
  });

  it("leaves the sun off the arc at night", async () => {
    harness.time.mockResolvedValue(NIGHT);
    harness.weather.mockResolvedValue(answer(weatherData(NIGHT), NIGHT));
    const page = await open();
    const t = createT("en");
    expectHeader(page, "en");
    const panel = byId(page, "weather-sun-panel")!;
    expect(panel.textContent).toContain(
      t("weather.sunrise", { time: "06:08" }),
    );
    expect(panel.textContent).toContain(t("weather.sunset", { time: "18:20" }));
    expect(byId(panel, "weather-sun")).toBeNull();
  });

  it("lists tomorrow and the next four days on one shared range scale", async () => {
    const page = await open();
    const rows = Array.from({ length: 5 }, (_, i) =>
      byId(page, `weather-day-${i}`),
    );
    expect(rows.filter((row) => row === null)).toEqual([]);
    const names = [1, 2, 3, 4, 5].map((offset) =>
      new Intl.DateTimeFormat("en", {
        weekday: "long",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, 27 + offset, 12))),
    );
    const spans = DAY_SPANS.slice(1);
    for (let i = 0; i < 5; i += 1) {
      const row = rows[i]!;
      const span = spans[i]!;
      expect(row.textContent).toContain(names[i]!);
      expect(row.textContent).toContain(`${span.high}°`);
      expect(row.textContent).toContain(`${span.low}°`);
      expect(row.textContent).toContain(`${span.rain}%`);
      expect(row.querySelector("img")).not.toBeNull();
    }
    const range = (i: number) => byId(rows[i]!, `weather-day-range-${i}`)!;
    // Shared across the five shown days: low 23 to high 33.
    const expected = [
      [20, 60],
      [10, 90],
      [0, 60],
      [10, 60],
      [20, 60],
    ];
    for (let i = 0; i < 5; i += 1) {
      expect(percent(range(i), "left")).toBeCloseTo(expected[i]![0]!, 0);
      expect(percent(range(i), "width")).toBeCloseTo(expected[i]![1]!, 0);
    }
  });

  it("draws equal day temperatures without dividing by zero", async () => {
    const flat = weatherData();
    if (flat.data_available) {
      flat.days = flat.days.map((day) => ({
        ...day,
        high_c: 25,
        low_c: 25,
      }));
    }
    harness.weather.mockResolvedValue(answer(flat, NOW));
    const page = await open();
    for (let i = 0; i < 5; i += 1) {
      const bar = byId(page, `weather-day-range-${i}`);
      expect(bar).not.toBeNull();
      expect(bar!.getAttribute("style") ?? "").not.toMatch(/NaN|Infinity/);
      for (const property of ["left", "width"] as const) {
        const raw = bar!.style.getPropertyValue(property);
        expect(raw).not.toBe("");
        const value = parseFloat(raw);
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
    }
  });

  it("credits the source, license, update time and area at the end", async () => {
    const page = await open();
    const t = createT("en");
    const source = byId(page, "weather-source")!;
    expect(source.textContent).toContain(
      t("weather.updatedAt", { time: "14:05" }),
    );
    expect(source.textContent).toContain(t("weather.area"));
    expect(source.textContent).toContain(t("weather.rounded"));
    const links = all(source, "a").map((a) => a.getAttribute("href"));
    expect(links).toEqual([SOURCE.url, SOURCE.license_url]);
  });

  it.each(UI_LOCALES)(
    "shows every section in %s with no missing key",
    async (locale) => {
      harness.locale = locale;
      const page = await open();
      const t = createT(locale);
      expectHeader(page, locale);
      expect(page.textContent).toContain(t("weather.conditions.partly_cloudy"));
      expect(page.textContent).toContain(t("weather.nextHours"));
      expect(page.textContent).toContain(t("weather.nextDays"));
      expect(page.textContent).toContain(t("weather.feels"));
      expect(page.textContent).toContain(t("weather.wind"));
      expect(page.textContent).toContain(t("weather.uv.high"));
      expect(page.textContent).toContain(t("weather.uvNote"));
      expect(page.textContent).toContain(t("weather.humidity"));
      expect(page.textContent).toContain(
        t("weather.sunrise", { time: "06:08" }),
      );
      expect(page.textContent).toContain(
        t("weather.sunset", { time: "18:20" }),
      );
      expect(page.textContent).toContain(
        t("weather.source", { source: "Open-Meteo" }),
      );
      expect(page.textContent).toContain(
        t("weather.license", { license: "CC BY 4.0" }),
      );
      expect(page.textContent).toContain(t("weather.area"));
      expect(page.textContent).toContain(t("weather.rounded"));
      const dayName = new Intl.DateTimeFormat(locale, {
        weekday: "long",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, 28, 12)));
      expect(byId(page, "weather-days")!.textContent).toContain(dayName);
      expect(page.textContent).not.toMatch(/\{\{|weather\.[a-z]/i);
    },
  );
});

describe("the weather page in Belem time", () => {
  it("uses the server's clock and Belem time for hours, days, sun and source", async () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).not.toBe(ZONE);
    const page = await open();
    const t = createT("en");

    const hours = byId(page, "weather-next-hours")!;
    const hourLabel = (i: number) =>
      byId(hours, `weather-hour-${i}`)!.textContent ?? "";
    expect(hourLabel(0)).toContain(t("weather.now"));
    expect(hourLabel(1)).toContain(t("weather.hour", { hour: "15" }));
    expect(hourLabel(1)).not.toContain(t("weather.hour", { hour: "10" }));

    const days = byId(page, "weather-days")!;
    const dayNames = new Intl.DateTimeFormat("en", {
      weekday: "long",
      timeZone: ZONE,
    });
    for (const offset of [1, 2, 3, 4, 5]) {
      expect(days.textContent).toContain(
        dayNames.format(new Date(Date.UTC(2026, 11, 27 + offset, 12))),
      );
    }

    const panel = byId(page, "weather-sun-panel")!;
    expect(panel.textContent).toContain(
      t("weather.sunrise", { time: "06:08" }),
    );
    expect(panel.textContent).toContain(t("weather.sunset", { time: "18:20" }));
    expect(panel.textContent).not.toContain("01:08");
    const sunrise = Date.parse("2026-12-27T09:08:00Z");
    const sunset = Date.parse("2026-12-27T21:20:00Z");
    expect(percent(byId(panel, "weather-sun")!, "left")).toBeCloseTo(
      ((NOW - sunrise) / (sunset - sunrise)) * 100,
      0,
    );

    const source = byId(page, "weather-source")!;
    expect(source.textContent).toContain(
      t("weather.updatedAt", { time: "14:05" }),
    );
    expect(source.textContent).not.toContain("09:05");
  });
});

describe("the weather page without a usable forecast", () => {
  it.each(BROKEN)(
    "keeps the header, shows the message and retries with no numbers when %s",
    async (_, breakIt) => {
      breakIt();
      const page = await open();
      const t = createT("en");
      expectHeader(page, "en");
      expect(all(page, "h1")).toHaveLength(1);
      expect(page.textContent).toContain(t("weather.unavailable"));
      expect(page.textContent).not.toMatch(/\d/);
      expect(byId(page, "weather-source")).toBeNull();
      expect(byId(page, "weather-next-hours")).toBeNull();

      const retry = retryButton(page);
      expect(retry).not.toBeNull();
      const callsBefore = harness.weather.mock.calls.length;
      harness.weather.mockResolvedValue(answer(weatherData(), NOW));
      await act(async () => {
        retry!.click();
      });
      await settle();
      expect(harness.weather.mock.calls.length).toBeGreaterThan(callsBefore);
      expect(page.textContent).toContain("31°");
      expect(page.textContent).not.toContain(t("weather.unavailable"));
    },
  );

  it("drops the numbers when the signal goes on an open page, and shows a new forecast when it is back", async () => {
    const page = await open();
    expect(byId(page, "weather-sky")?.textContent).toContain("31°");
    const expectNothing = () => {
      expect(page.textContent).toContain(createT("en")("weather.unavailable"));
      expect(retryButton(page)).not.toBeNull();
      expect(page.textContent).not.toMatch(/\d+\s*[°%]/);
      expect(byId(page, "weather-tiles")).toBeNull();
    };

    await signal(false);
    expectNothing();
    await act(async () => retryButton(page)!.click());
    await settle();
    expectNothing();

    const newer = weatherData();
    if (newer.data_available) newer.hours[0]!.temp_c = 22;
    harness.weather.mockReset().mockResolvedValue(answer(newer));
    await signal(true);
    await settle();
    expect(harness.weather).toHaveBeenCalledTimes(1);
    expect(byId(page, "weather-sky")?.textContent).toContain("22°");
  });

  it("shows no numbers when the forecast expired without signal, the server's time is unknown and the new read fails", async () => {
    harness.time.mockRejectedValue(new Error("down"));
    const page = await open();
    expect(byId(page, "weather-sky")?.textContent).toContain("31°");

    await signal(false);
    harness.weather.mockReset().mockResolvedValue(OFFLINE);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(166 * MINUTE);
    });
    const reads = harness.weather.mock.calls.length;
    await signal(true);
    // Before the new read has answered, and after it failed.
    expect(page.textContent).not.toMatch(/\d+\s*[°%]/);
    await settle();
    expect(harness.weather.mock.calls.length).toBeGreaterThan(reads);
    expect(page.textContent).toContain(createT("en")("weather.unavailable"));
    expect(page.textContent).not.toMatch(/\d+\s*[°%]/);
    expect(byId(page, "weather-tiles")).toBeNull();
  });

  it("shows loading skeleton and no forecast while the read is pending", async () => {
    harness.weather.mockReturnValue(new Promise(() => {}));
    const page = await open();
    const t = createT("en");
    expect(harness.weather).toHaveBeenCalledTimes(1);
    expectHeader(page, "en");
    const bars = all(page, '[role="progressbar"]');
    expect(bars).toHaveLength(1);
    expect(bars[0]?.getAttribute("aria-label")).toBe(t("weather.loading"));
    expect(page.querySelectorAll("*").length).toBeGreaterThan(4);
    expect(byId(page, "weather-source")).toBeNull();
    expect(page.textContent).not.toContain("31°");
  });

  it("renders the loading state and makes no request in the static export", () => {
    harness.weather.mockResolvedValue(answer(weatherData(), NOW));
    const html = renderToStaticMarkup(
      <ThemeProvider initialModeSetting="light">
        <Weather />
      </ThemeProvider>,
    );
    const t = createT("en");
    expect(harness.weather).not.toHaveBeenCalled();
    expect(html).toContain('role="progressbar"');
    expect(html).toContain(t("weather.loading"));
    expect(html.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(html).not.toContain("31°");
  });
});
