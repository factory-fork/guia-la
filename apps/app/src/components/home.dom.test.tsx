// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@guia-la/api-client";
import { UI_LOCALES, type Locale } from "@guia-la/core";
import type { WeatherData } from "@guia-la/contracts";
import { cotijubaPreset, selectTokens } from "@guia-la/ui";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { sampleContent } from "../../../../tools/launch/sample-content";
import { createT } from "@/i18n";

/**
 * The home page and the bottom bar (issues #219, #228), rendered whole with
 * the API stood in. Failure classes served: a page with no times that looks
 * finished, a tide or a boat the API never gave, a link to a page that the
 * destination doesn't have, text missing in one of the six languages, and
 * weather that shows stale, duplicated or misplaced on the page.
 */

const NOW = Date.parse("2026-12-27T17:20:00Z"); // 14:20 on the island

const harness = vi.hoisted(() => ({
  locale: "en" as Locale,
  pathname: "/en",
  destination: "cotijuba" as "cotijuba" | "serra",
  boats: vi.fn(),
  tides: vi.fn(),
  weather: vi.fn(),
  time: vi.fn(),
  widgets: ["local-services", "places", "tides", "transport"],
  first: "",
}));

vi.mock("@/config/runtime", () => ({
  getAppConfig: () => ({ destinationId: harness.destination }),
}));
vi.mock("@/data/api", () => ({
  hasApi: () => true,
  readNextBoats: (limit: number) => harness.boats(limit),
  readTides: () => harness.tides(),
  readWeather: () => harness.weather(),
  readServerTime: () => harness.time(),
}));
vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: loadFixture(harness.destination, "destination"),
      categories: loadFixture(harness.destination, "categories"),
      places: (
        loadFixture(harness.destination, "places") as { slug: string }[]
      ).toSorted(
        (a, b) =>
          Number(b.slug === harness.first) - Number(a.slug === harness.first),
      ),
    },
  }),
}));
vi.mock("@/lib/visible-widgets", () => ({
  useVisibleWidgets: () =>
    Object.fromEntries(harness.widgets.map((id) => [id, {}])),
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
  const react = await import("react");
  return {
    useIsFocused: () => true,
    useLocalSearchParams: () => ({ locale: harness.locale }),
    usePathname: () => harness.pathname,
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      react.cloneElement(children as ReactElement<{ href?: string }>, { href }),
  };
});

const { default: Home } = await import("@/app/[locale]/index");
const { BottomBar } = await import("./bottom-bar");

const departure = (local_time: string, from: string, to: string) => ({
  schedule_id: `${from}-${local_time}`,
  route_from: from,
  route_to: to,
  operator: "Synthetic",
  departs_at: new Date(`2026-12-27T${local_time}:00-03:00`).toISOString(),
  local_date: "2026-12-27",
  local_time,
  day: "today",
});
const boatData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-27",
  next_service_date: null,
  departures: [
    departure("15:00", "Cotijuba", "Icoaraci"),
    departure("15:30", "Icoaraci", "Cotijuba"),
    departure("18:30", "Cotijuba", "Icoaraci"),
  ],
};
const tideData = {
  ok: true,
  data: {
    data_available: true,
    table: { station: "Ilha do Mosqueiro" },
    points: [
      { at: "2026-12-27T20:30:00.000Z", local_time: "17:30", turn: "high" },
      { at: "2026-12-27T21:00:00.000Z", local_time: "18:00" },
    ],
  },
};

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const ZONE = "America/Belem";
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

/** The present hour's values, then the next five hours and the rest. */
const TEMPS = [
  31, 30, 29, 28, 27, 26, 25, 26, 27, 28, 29, 30, 31, 32, 32, 31, 30, 29, 29,
  30, 31, 32, 32, 31, 30,
];
const CHANCES = [
  10, 20, 30, 45, 55, 70, 40, 15, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
  10, 10, 10, 10, 10, 10,
];
const DAY_SPANS = [
  { high: 32, low: 24, rain: 70, code: 61 },
  { high: 30, low: 25, rain: 30, code: 2 },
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
      uv: 5,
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

const meta = (now = NOW) => ({
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: iso(now),
  source: "d1",
  valid_until: null,
  cache: "public-short" as const,
});

function weatherAnswer(data: WeatherData, now = NOW): ApiResult<WeatherData> {
  return { ok: true, data, meta: meta(now) };
}

/** No forecast today: the default, so every old test sees the old page. */
const unavailableWeather = (
  reason: Extract<WeatherData, { data_available: false }>["reason"] = "stale",
): ApiResult<WeatherData> =>
  weatherAnswer(
    {
      data_available: false,
      reason,
      timezone: ZONE,
      local_date: "2026-12-27",
      last_good_fetch_at: iso(NOW - 4 * HOUR),
    },
    NOW,
  );

const OFFLINE_WEATHER: ApiResult<WeatherData> = {
  ok: false,
  status: 0,
  error: {
    code: "internal_error",
    reason: "internal_error",
    message: "network error",
    requestId: "unknown",
  },
};

let handle: ReturnType<typeof renderWithTheme> | undefined;
async function render(ui: ReactNode) {
  handle = renderWithTheme(ui);
  for (let i = 0; i < 5; i += 1) await act(async () => {});
  return handle.container;
}
async function settle() {
  for (let i = 0; i < 8; i += 1) await act(async () => {});
  return handle!.container;
}
/** The phone's signal goes or comes back on the open page. */
async function signal(online: boolean) {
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
const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
const follows = (before: Element, after: Element) =>
  Boolean(before.compareDocumentPosition(after) & 4);
const leafText = (root: ParentNode, text: string) =>
  all(root, "*").find(
    (element) =>
      element.children.length === 0 &&
      (element.textContent ?? "").trim() === text,
  ) ?? null;
const sameColor = (element: HTMLElement, hex: string) => {
  const got = getComputedStyle(element).backgroundColor;
  const want = [1, 3, 5].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16),
  );
  const nums = (got.match(/[\d.]+/g) ?? []).map(Number);
  return want.every((part, i) => nums[i] === part);
};

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.assign(harness, {
    locale: "en",
    pathname: "/en",
    destination: "cotijuba",
    widgets: ["local-services", "places", "tides", "transport"],
    first: "",
  });
  harness.boats.mockReset().mockResolvedValue(boatData);
  harness.tides.mockReset().mockResolvedValue(tideData);
  harness.weather.mockReset().mockResolvedValue(unavailableWeather());
  // The phone's clock is right, unless a test says otherwise.
  harness.time.mockReset().mockImplementation(async () => Date.now());
});
afterEach(() => {
  handle?.unmount();
  handle = undefined;
  vi.restoreAllMocks();
});

describe("home", () => {
  const sample = sampleContent(new Date(NOW)) as {
    boats: { fares: { rates: { saturday: number } } }[];
  };
  const fareCentavos = sample.boats[0]!.fares.rates.saturday;
  const quote = {
    ...boatData,
    departures: [{ ...boatData.departures[0]!, fareCentavos }],
  };
  it("shows the fare source and dates independently of the timetable", async () => {
    harness.boats.mockResolvedValue({
      ...quote,
      departures: [
        {
          ...quote.departures[0],
          fareInfo: {
            source: "Fare office",
            checkedAt: "2026-12-01",
            validUntil: "2026-12-31",
          },
        },
      ],
    });
    const page = await render(<Home />);
    expect(byId(page, "next-boats")?.textContent).toMatch(
      /Fare office.*Dec 1, 2026.*Dec 31, 2026/,
    );
  });
  it("fare review shows a standalone quote before clock sync", async () => {
    harness.time.mockRejectedValue(new Error("down"));
    harness.boats.mockResolvedValue(quote);
    const page = await render(<Home />);
    expect(byId(page, "next-boats")?.textContent).toContain("15:00R$");
  });
  it("hides a quote already expired on first render before the timer runs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      await vi.advanceTimersByTimeAsync(1200);
      harness.time.mockRejectedValue(new Error("offline"));
      harness.boats.mockResolvedValue({ ...quote, fareDeadline: 1100 });
      const page = await render(<Home />);
      expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
      expect(page.textContent).not.toContain("R$");
    } finally {
      vi.useRealTimers();
    }
  });
  it("expires a quote and rechecks boats even if the clock stays down", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      harness.time.mockRejectedValue(new Error("down"));
      harness.boats
        .mockResolvedValueOnce({
          ...quote,
          fareDeadline: performance.now() + 1000,
        })
        .mockRejectedValue(new Error("offline"));
      const page = await render(<Home />);
      expect(page.textContent).toContain("R$");
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      expect(page.textContent).not.toContain("R$");
      expect(harness.boats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fare review removes a quote when the API withdraws it at local midnight", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    try {
      const tomorrow = {
        ...departure("07:00", "Cotijuba", "Icoaraci"),
        departs_at: "2026-12-28T10:00:00Z",
        local_date: "2026-12-28",
      };
      harness.boats
        .mockResolvedValueOnce({
          ...boatData,
          departures: [{ ...tomorrow, day: "tomorrow", fareCentavos }],
        })
        .mockResolvedValue({
          ...boatData,
          local_date: tomorrow.local_date,
          departures: [tomorrow],
        });
      const page = await render(<Home />);
      expect(byId(page, "next-boats")?.textContent).toContain("R$");
      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-28T03:00:01Z"));
      await act(async () => vi.advanceTimersByTime(15000));
      for (let i = 0; i < 5; i++) await act(async () => {});
      expect(byId(page, "next-boat-time")?.textContent).toBe("07:00");
      expect(byId(page, "next-boats")?.textContent).not.toContain("R$");
    } finally {
      vi.useRealTimers();
    }
  });
  it("opens on the next boat off the island, and the next one back", async () => {
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    const boats = byId(page, "next-boats")?.textContent;
    expect(boats).toContain("Next boat to Icoaraci");
    expect(boats).toContain("in 40 min");
    expect(boats).toContain("From Icoaraci to Cotijuba: 15:30");
    expect(harness.boats).toHaveBeenCalledWith(20);
  });

  it.each([
    ["three hours ahead", 3 * 3_600_000],
    ["three hours behind", -3 * 3_600_000],
    ["a day ahead", 24 * 3_600_000],
  ])("counts from the server's time on a phone %s", async (_, wrong) => {
    vi.mocked(Date.now).mockReturnValue(NOW + wrong);
    harness.time.mockResolvedValue(NOW);
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(byId(page, "next-boats")?.textContent).toContain("in 40 min");
    expect(byId(page, "river-strip")?.getAttribute("aria-label")).toContain(
      "Boats 15:00, Boats 18:30, high tide 17:30",
    );
    expect(harness.boats).toHaveBeenCalledTimes(1);
  });

  it("shows the times and counts nothing while the server's time is unknown", async () => {
    vi.mocked(Date.now).mockReturnValue(NOW + 3 * 3_600_000);
    harness.time.mockRejectedValue(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(byId(page, "next-boats")?.textContent).not.toMatch(/\bin \d/);
    expect(byId(page, "river-strip")).toBeNull();
  });

  it("asks for the time and the boats again when the phone's clock is changed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      harness.time.mockResolvedValue(NOW);
      const page = await render(<Home />);
      vi.mocked(Date.now).mockReturnValue(NOW + 2 * 3_600_000);
      await act(async () => vi.advanceTimersByTime(15_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.time).toHaveBeenCalledTimes(2);
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(byId(page, "next-boats")?.textContent).toContain("in 40 min");
    } finally {
      vi.useRealTimers();
    }
  });

  it("brings back no boat that left when the time is lost and nothing answers", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const page = await render(<Home />);
      harness.boats.mockRejectedValue(new Error("down"));
      harness.time.mockRejectedValue(new Error("down"));
      vi.mocked(Date.now).mockReturnValue(NOW + 2 * 3_600_000);
      await act(async () => vi.advanceTimersByTime(15_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(byId(page, "next-boat-time")).toBeNull();
      expect(byId(page, "river")?.textContent).toContain(
        "The boat times didn't load.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for the time again when one request never ends", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      harness.time.mockReturnValueOnce(new Promise(() => {}));
      const page = await render(<Home />);
      expect(byId(page, "river-strip")).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(harness.time.mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads again when midnight passes before the first answer about the time", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      let answer: (time: number) => void = () => {};
      harness.time.mockReturnValueOnce(
        new Promise<number>((resolve) => (answer = resolve)),
      );
      await render(<Home />);
      expect(harness.boats).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3_000);
      await act(async () => answer(Date.parse("2026-12-28T03:00:01Z")));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.boats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the rest of the day aloud, with the tide's station", async () => {
    const page = await render(<Home />);
    expect(byId(page, "river-strip")?.getAttribute("aria-label")).toBe(
      "Later today on the river, Boats 15:00, Boats 18:30, high tide 17:30",
    );
    expect(page.textContent).toContain(
      "Tide times for Ilha do Mosqueiro. Not for navigation.",
    );
  });

  it("keeps the boats when the tide doesn't answer", async () => {
    harness.tides.mockRejectedValue(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(page.textContent).not.toContain("high tide");
    expect(page.textContent).not.toContain("Not for navigation");
  });

  it("says that the boats didn't load, and tries again when asked", async () => {
    harness.boats.mockRejectedValueOnce(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "river")?.textContent).toContain(
      "The boat times didn't load.",
    );
    expect(byId(page, "next-boat-time")).toBeNull();
    // The rest of the page is there all the same.
    expect(byId(page, "drawn-map")).not.toBeNull();
    const retry = page.querySelector<HTMLElement>('[role="button"]')!;
    expect(retry.textContent).toBe("Try again");
    await act(async () => retry.click());
    for (let i = 0; i < 5; i += 1) await act(async () => {});
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
  });

  it("asks for more boats when the ones it was given have left", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
    // Both ways of counting time agree: the phone was awake all along.
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    try {
      const page = await render(<Home />);
      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-27T21:31:00Z"));
      await act(async () => vi.advanceTimersByTime(15_000));
      expect(harness.boats).toHaveBeenCalledTimes(1);
      harness.boats.mockResolvedValue({
        ...boatData,
        departures: [departure("19:30", "Cotijuba", "Icoaraci")],
      });
      await act(async () => vi.advanceTimersByTime(120_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(byId(page, "next-boat-time")?.textContent).toBe("19:30");
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks again when the island's day changes, not when it is midnight elsewhere", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    // Both ways of counting time agree: the phone was awake all along.
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    try {
      await render(<Home />);
      const tick = async (iso: string) => {
        vi.mocked(Date.now).mockReturnValue(Date.parse(iso));
        await act(async () => vi.advanceTimersByTime(15_000));
        for (let i = 0; i < 5; i += 1) await act(async () => {});
      };
      await tick("2026-12-28T00:30:00Z"); // 21:30 on the island
      expect(harness.boats).toHaveBeenCalledTimes(1);
      await tick("2026-12-28T03:00:10Z"); // midnight on the island
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(harness.tides).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no time when the timetable has ended", async () => {
    harness.boats.mockResolvedValue({
      ...boatData,
      data_available: false,
      reason: "schedule_expired",
      departures: [],
    });
    harness.tides.mockResolvedValue({ ok: false });
    const page = await render(<Home />);
    expect(byId(page, "river")?.textContent).toContain(
      "No boat times to show right now.",
    );
    expect(byId(page, "river-strip")).toBeNull();
  });

  it("looks again when the timetable that had ended is back", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    try {
      harness.boats.mockResolvedValueOnce({
        ...boatData,
        data_available: false,
        reason: "schedule_invalid",
        departures: [],
      });
      const page = await render(<Home />);
      const before = byId(page, "river")?.textContent;
      expect(before).toContain("No boat times to show right now.");
      // Another answer like it: the page asks behind what it shows.
      let answer!: () => void;
      harness.boats.mockImplementationOnce(
        () => new Promise((_, reject) => (answer = () => reject(new Error()))),
      );
      await act(async () => vi.advanceTimersByTime(120_000));
      expect(byId(page, "river")?.textContent).toBe(before);
      await act(async () => answer());
      expect(byId(page, "river")?.textContent).toBe(before);
      await act(async () => vi.advanceTimersByTime(120_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the time of a boat at the end of the strip in sight", async () => {
    harness.boats.mockResolvedValue({
      ...boatData,
      departures: [departure("23:59", "Cotijuba", "Icoaraci")],
    });
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-27T21:00:00Z"));
    const strip = byId(await render(<Home />), "river-strip")!;
    const time = strip.querySelector<HTMLElement>(
      '[data-testid="strip-time-23:59"]',
    )!;
    expect(time.textContent).toBe("23:59");
    // It ends where the strip ends, however large the visitor's text is.
    expect(Number.parseFloat(time.style.right)).toBe(0);
    expect(time.style.left).toBe("");
  });

  it("keeps a pin at the island's western edge on a small screen", async () => {
    harness.first = "praia-das-garcas";
    const pin = byId(await render(<Home />), "pin-praia-das-garcas");
    const { left, marginLeft } = (pin as HTMLElement).style;
    expect(
      (Number.parseFloat(left) / 100) * 320 + Number.parseFloat(marginLeft),
    ).toBeGreaterThanOrEqual(0);
  });

  it("marks what is not in the visitor's language, as the list does", async () => {
    const t = createT("en");
    const page = await render(<Home />);
    expect(byId(page, "starter-praia-da-ponta-norte")?.textContent).toContain(
      t("common.machineTranslated"),
    );
    harness.first = "praia-do-vento-leste";
    handle?.unmount();
    const other = await render(<Home />);
    expect(byId(other, "starter-praia-do-vento-leste")?.textContent).toContain(
      t("common.showingOriginal", { locale: "pt-BR" }),
    );
  });

  it("links places, the boats, the tides and the street map", async () => {
    const page = await render(<Home />);
    const links = hrefs(page);
    for (const path of [
      "/",
      "/en/places",
      "/en/places/praia-da-ponta-norte",
      "/en/widgets/transport",
      "/en/widgets/tides",
      "/en/widgets/places",
      "/en/privacy",
    ]) {
      expect(links).toContain(path);
    }
    expect(page.textContent).toContain("© OpenStreetMap contributors");
  });

  it("says the language aloud with the letters it shows", async () => {
    const link = byId(await render(<Home />), "language-link");
    expect(link?.textContent).toBe("EN");
    expect(link?.getAttribute("aria-label")).toBe("EN, Language: English");
  });

  it("has no boats, tides or drawn map where the destination has none", async () => {
    harness.destination = "serra";
    harness.widgets = ["places", "trails"];
    const page = await render(<Home />);
    expect(page.querySelector("h1")?.textContent).toBe("Serra Vidraça");
    expect(byId(page, "river")).toBeNull();
    expect(byId(page, "drawn-map")).toBeNull();
    expect(harness.boats).not.toHaveBeenCalled();
    expect(page.textContent).not.toContain("OpenStreetMap");
  });

  it.each(UI_LOCALES)("%s: every line is in the catalog", async (locale) => {
    harness.locale = locale;
    const page = await render(<Home />);
    expect(page.textContent).toContain(createT(locale)("home.start"));
    expect(page.innerHTML).not.toMatch(/(?:home|nav)\.[a-z]|\{\{/i);
  });

  it("shows one tile for each kind with a place, opening the filtered list", async () => {
    const page = await render(<Home />);
    const categories = loadFixture("cotijuba", "categories") as {
      id: string;
    }[];
    const places = loadFixture("cotijuba", "places") as {
      category: string;
    }[];
    const used = categories
      .filter(({ id }) => places.some(({ category }) => category === id))
      .map(({ id }) => id);
    const tiles = [...page.querySelectorAll('[data-testid^="kind-tile-"]')];
    expect(tiles.map((el) => el.getAttribute("data-testid"))).toEqual(
      used.map((id) => `kind-tile-${id}`),
    );
    expect(tiles.map((el) => el.getAttribute("href"))).toEqual(
      used.map((id) => `/en/places?kind=${id}`),
    );
    // Kinds with no place on Cotijuba (e.g. waterfall) do not appear.
    expect(byId(page, "kind-tile-waterfall")).toBeNull();
  });
});

const BROKEN_WEATHER: readonly [string, () => void][] = [
  [
    "the read is loading",
    () => harness.weather.mockReturnValue(new Promise(() => {})),
  ],
  [
    "the server has no forecast",
    () => harness.weather.mockResolvedValue(unavailableWeather()),
  ],
  [
    "the read fails",
    () => harness.weather.mockRejectedValue(new Error("down")),
  ],
  [
    "the phone is offline",
    () => harness.weather.mockResolvedValue(OFFLINE_WEATHER),
  ],
  [
    "the forecast has expired",
    () => {
      const expired = weatherData();
      if (expired.data_available) expired.expires_at = iso(NOW - 1);
      harness.weather.mockResolvedValue(weatherAnswer(expired, NOW));
    },
  ],
];

describe("weather on the home page", () => {
  it("puts the pill in the header between the name and the language button, with a full spoken label and a 44 px target", async () => {
    harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
    const page = await render(<Home />);
    await settle();
    const t = createT("en");
    const name = page.querySelector("h1")!;
    const pill = byId(page, "weather-pill");
    const language = byId(page, "language-link")!;
    expect(pill).not.toBeNull();
    const link = pill!;
    expect(follows(name, link)).toBe(true);
    expect(follows(link, language)).toBe(true);
    expect(link.getAttribute("href")).toBe("/en/weather");
    const label = link.getAttribute("aria-label") ?? "";
    expect(label).toContain(t("weather.title"));
    expect(label).toContain("31°");
    expect(label).toContain(t("weather.conditions.partly_cloudy"));
    expect(link.textContent).toContain("31°");
    const icon = link.querySelector("img");
    expect(icon).not.toBeNull();
    expect(icon!.getAttribute("alt")).toBe("");
    const size = Math.max(
      Number.parseFloat(link.style.minHeight || "0"),
      Number.parseFloat(link.style.height || "0"),
    );
    expect(size).toBeGreaterThanOrEqual(44);
  });

  it("credits the forecast's source beside the pill, with a link to it", async () => {
    const data = weatherData();
    if (!data.data_available) throw new Error("this needs a forecast");
    harness.weather.mockResolvedValue(weatherAnswer(data));
    const page = await render(<Home />);
    await settle();
    const t = createT("en");
    const pill = byId(page, "weather-pill")!;
    const credit = byId(page, "weather-pill-source")!;
    expect(credit).not.toBeNull();
    expect(credit.parentElement).toBe(pill.parentElement);
    expect(follows(pill, credit)).toBe(true);
    expect(credit.getAttribute("href")).toBe(data.source.url);
    // Short beside the name; whole for a screen reader.
    expect(credit.textContent).toBe(data.source.name);
    expect(credit.getAttribute("aria-label")).toBe(
      t("weather.source", { source: data.source.name }),
    );
    expect(Number.parseFloat(credit.style.minHeight)).toBeGreaterThanOrEqual(
      44,
    );
  });

  it("says each hour aloud with what its percentage is of", async () => {
    const data = weatherData();
    harness.weather.mockResolvedValue(weatherAnswer(data));
    const page = await render(<Home />);
    await settle();
    if (!data.data_available) throw new Error("the sample is a forecast");
    const t = createT("en");
    const card = byId(page, "weather-card")!;
    for (const [index, hour] of data.hours.slice(1, 6).entries()) {
      const column = byId(card, `weather-hour-${index}`)!;
      expect(column.getAttribute("role")).toBe("img");
      expect(column.getAttribute("aria-label")).toBe(
        [
          t("weather.hour", { hour: Number(hour.local_time.slice(0, 2)) }),
          `${Math.round(hour.temp_c)}°`,
          t("weather.rain.chanceOf", { chance: hour.rain_chance }),
        ].join(", "),
      );
    }
  });

  it("shows the same rounded temperature in the pill and the card from one request and one server clock", async () => {
    const data = weatherData();
    if (data.data_available) {
      data.hours[0] = { ...data.hours[0]!, temp_c: 30.6, feels_c: 36.4 };
    }
    harness.weather.mockResolvedValue(weatherAnswer(data));
    const page = await render(<Home />);
    await settle();
    expect(harness.weather).toHaveBeenCalledTimes(1);
    expect(harness.time).toHaveBeenCalledTimes(1);
    const pill = byId(page, "weather-pill");
    const card = byId(page, "weather-card");
    expect(pill).not.toBeNull();
    expect(card).not.toBeNull();
    expect(pill!.textContent).toContain("31°");
    expect(card!.textContent).toContain("31°");
    expect(card!.textContent).toContain("feels like 36°");
  });

  it("places the card after the river and before the starters, with now, rain, five hours, three days, wind, link and source in order", async () => {
    harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
    const page = await render(<Home />);
    await settle();
    const t = createT("en");
    const card = byId(page, "weather-card");
    expect(card).not.toBeNull();
    const weatherCard = card!;
    const river = byId(page, "river")!;
    const starter = page.querySelector('[data-testid^="starter-"]')!;
    expect(follows(river, weatherCard)).toBe(true);
    expect(follows(weatherCard, starter)).toBe(true);

    const title = t("weather.cardTitle");
    const feels = t("weather.feelsLike", { temp: "36" });
    const condition = t("weather.conditions.partly_cloudy");
    const rain = t("weather.rain.later", {
      from: t("weather.hour", { hour: "18" }),
      to: t("weather.hour", { hour: "20" }),
    });
    const wind = t("weather.windLine", {
      from: t("weather.windFrom.e"),
      speed: "14",
    });
    expect(weatherCard.textContent).toContain(title);
    const mainTemp = leafText(weatherCard, "31°");
    expect(mainTemp).not.toBeNull();
    expect(
      Number.parseFloat(getComputedStyle(mainTemp!).fontSize),
    ).toBeGreaterThanOrEqual(28);
    expect(weatherCard.textContent).toContain(feels);
    expect(weatherCard.textContent).toContain(condition);
    expect(weatherCard.querySelector("img")).not.toBeNull();
    for (const image of all(weatherCard, "img")) {
      expect(image.getAttribute("alt")).toBe("");
    }
    expect(weatherCard.textContent).toContain(rain);
    const rainLine = leafText(weatherCard, rain);
    expect(rainLine).not.toBeNull();
    const rainWeight = getComputedStyle(rainLine!).fontWeight;
    expect(
      rainWeight === "bold" || Number.parseInt(rainWeight, 10) >= 600,
    ).toBe(true);

    const grid = byId(weatherCard, "weather-hours-grid");
    expect(grid).not.toBeNull();
    const columns = Array.from({ length: 5 }, (_, i) =>
      byId(grid!, `weather-hour-${i}`),
    );
    expect(columns.filter((column) => column === null)).toEqual([]);
    for (let i = 0; i < 5; i += 1) {
      const column = columns[i]!;
      const hour = 15 + i;
      expect(column.textContent).toContain(t("weather.hour", { hour }));
      expect(column.textContent).toContain(`${TEMPS[1 + i]}°`);
      expect(column.textContent).toContain(`${CHANCES[1 + i]}%`);
      expect(column.querySelector("img")).not.toBeNull();
    }

    const days = byId(weatherCard, "weather-days");
    expect(days).not.toBeNull();
    const rows = Array.from({ length: 3 }, (_, i) =>
      byId(days!, `weather-day-${i}`),
    );
    expect(rows.filter((row) => row === null)).toEqual([]);
    expect(byId(days!, "weather-day-3")).toBeNull();
    const dayName = (offset: number) =>
      new Intl.DateTimeFormat("en", {
        weekday: "short",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, 27 + offset, 12)));
    for (let i = 0; i < 3; i += 1) {
      const span = DAY_SPANS[i + 1]!;
      const row = rows[i]!;
      expect(row.textContent).toContain(dayName(1 + i));
      expect(row.textContent).toContain(`${span.high}°`);
      expect(row.textContent).toContain(`${span.low}°`);
      expect(row.querySelector("img")).not.toBeNull();
    }

    expect(weatherCard.textContent).toContain(wind);
    const see = t("weather.see");
    const link = all(weatherCard, "a[href]").find(
      (a) => a.getAttribute("href") === "/en/weather",
    );
    expect(link).not.toBeNull();
    expect(link!.textContent?.trim()).toBe(see);
    const source = byId(weatherCard, "weather-source");
    expect(source).not.toBeNull();
    const updated = t("weather.updatedAt", { time: "14:05" });
    expect(follows(link!, source!)).toBe(true);
    expect(source!.textContent).toContain(updated);
    expect(source!.textContent).toContain(t("weather.area"));
    expect(source!.textContent).toContain(t("weather.rounded"));
    expect(all(source!, "a[href]").map((a) => a.getAttribute("href"))).toEqual([
      SOURCE.url,
      SOURCE.license_url,
    ]);

    const text = weatherCard.textContent ?? "";
    const pieces = [
      title,
      "31°",
      feels,
      condition,
      rain,
      t("weather.hour", { hour: 15 }),
      wind,
      see,
      updated,
    ];
    let cursor = -1;
    for (const piece of pieces) {
      const at = text.indexOf(piece, cursor + 1);
      expect(at, piece).toBeGreaterThan(cursor);
      cursor = at;
    }
  });

  it("shows tomorrow and the next two days even when the forecast starts with tomorrow", async () => {
    const data = weatherData();
    if (data.data_available) data.days = data.days.slice(1);
    harness.weather.mockResolvedValue(weatherAnswer(data));
    const page = await render(<Home />);
    await settle();
    const card = byId(page, "weather-card");
    expect(card).not.toBeNull();
    const days = byId(card!, "weather-days");
    expect(days).not.toBeNull();
    const dayName = (offset: number) =>
      new Intl.DateTimeFormat("en", {
        weekday: "short",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, 27 + offset, 12)));
    for (let i = 0; i < 3; i += 1) {
      const row = byId(days!, `weather-day-${i}`);
      expect(row).not.toBeNull();
      expect(row!.textContent).toContain(dayName(1 + i));
    }
  });

  it.each(BROKEN_WEATHER)(
    "shows neither pill nor card, and changes nothing else, when %s",
    async (_, breakIt) => {
      const t = createT("en");
      harness.weather.mockReset().mockResolvedValue(unavailableWeather());
      const baselinePage = await render(<Home />);
      await settle();
      const baseline = baselinePage.innerHTML;
      expect(byId(baselinePage, "weather-pill")).toBeNull();
      expect(byId(baselinePage, "weather-card")).toBeNull();
      expect(byId(baselinePage, "weather-source")).toBeNull();
      expect(baselinePage.textContent).not.toContain(t("weather.cardTitle"));
      expect(baselinePage.textContent).not.toContain(t("weather.loading"));
      expect(baselinePage.textContent).not.toContain(t("weather.unavailable"));
      expect(hrefs(baselinePage)).not.toContain("/en/weather");
      const header = baselinePage.querySelector("h1")!.parentElement!;
      expect([...header.children]).toEqual([
        baselinePage.querySelector("h1"),
        byId(baselinePage, "language-link"),
      ]);
      expect(byId(baselinePage, "next-boat-time")?.textContent).toBe("15:00");
      expect(byId(baselinePage, "river-strip")).not.toBeNull();
      handle?.unmount();
      handle = undefined;

      breakIt();
      const page = await render(<Home />);
      await settle();
      expect(byId(page, "weather-pill")).toBeNull();
      expect(byId(page, "weather-card")).toBeNull();
      expect(byId(page, "weather-source")).toBeNull();
      expect(page.textContent).not.toContain(t("weather.cardTitle"));
      expect(page.textContent).not.toContain(t("weather.loading"));
      expect(page.textContent).not.toContain(t("weather.unavailable"));
      expect(hrefs(page)).not.toContain("/en/weather");
      expect(page.innerHTML).toBe(baseline);
    },
  );

  it("takes the pill and the card away when the signal goes, and shows a new forecast when it is back", async () => {
    harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
    const page = await render(<Home />);
    await settle();
    expect(byId(page, "weather-pill")?.textContent).toContain("31°");
    expect(byId(page, "weather-card")).not.toBeNull();

    await signal(false);
    expect(byId(page, "weather-pill")).toBeNull();
    expect(byId(page, "weather-card")).toBeNull();
    expect(page.textContent).not.toContain("°");

    const newer = weatherData();
    if (newer.data_available) newer.hours[0]!.temp_c = 22;
    harness.weather.mockResolvedValue(weatherAnswer(newer));
    await signal(true);
    await settle();
    expect(harness.weather).toHaveBeenCalledTimes(2);
    expect(byId(page, "weather-pill")?.textContent).toContain("22°");
    expect(byId(page, "weather-card")?.textContent).toContain("22°");
  });

  it("shows no numbers when the forecast expired without signal, the server's time is unknown and the new read fails", async () => {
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
    try {
      harness.time.mockRejectedValue(new Error("down"));
      harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
      const page = await render(<Home />);
      await settle();
      expect(byId(page, "weather-pill")?.textContent).toContain("31°");

      await signal(false);
      harness.weather.mockReset().mockRejectedValue(new Error("down"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(166 * MINUTE);
      });
      const reads = harness.weather.mock.calls.length;
      await signal(true);
      // Before the new read has answered, and after it failed.
      expect(page.textContent).not.toContain("°");
      await settle();
      expect(harness.weather.mock.calls.length).toBeGreaterThan(reads);
      expect(byId(page, "weather-pill")).toBeNull();
      expect(byId(page, "weather-card")).toBeNull();
      expect(page.textContent).not.toContain("°");
    } finally {
      vi.useRealTimers();
    }
  });

  it("names no day that has begun among the next days, with yesterday's answer after midnight", async () => {
    // 00:20 on the 28th, and the answer was made on the 27th: the read after
    // midnight is still on its way, or it failed.
    vi.mocked(Date.now).mockReturnValue(belem(28, 0, 20));
    harness.weather.mockResolvedValue(
      weatherAnswer(weatherData(belem(27, 23, 30)), belem(27, 23, 30)),
    );
    const page = await render(<Home />);
    await settle();
    const name = (day: number) =>
      new Intl.DateTimeFormat("en", {
        weekday: "short",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, day, 12)));
    const card = byId(page, "weather-card")!;
    for (const i of [0, 1, 2]) {
      expect(byId(card, `weather-day-${i}`)?.textContent).toContain(
        name(29 + i),
      );
    }
  });

  it("reads the weather again when the island's day changes, with one server clock", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      vi.spyOn(performance, "now").mockImplementation(() => Date.now());
      harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
      await render(<Home />);
      await settle();
      expect(harness.time).toHaveBeenCalledTimes(1);
      expect(harness.weather).toHaveBeenCalledTimes(1);
      vi.mocked(Date.now).mockReturnValue(NOW + DAY);
      await act(async () => vi.advanceTimersByTime(15_000));
      for (let i = 0; i < 8; i += 1) await act(async () => {});
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(harness.tides).toHaveBeenCalledTimes(2);
      expect(harness.weather).toHaveBeenCalledTimes(2);
      expect(harness.time).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes the pill and card colours from the theme's soft token", async () => {
    harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
    const page = await render(<Home />);
    await settle();
    const soft = selectTokens(cotijubaPreset, "light").colors.soft;
    const pill = byId(page, "weather-pill");
    const card = byId(page, "weather-card");
    expect(pill).not.toBeNull();
    expect(card).not.toBeNull();
    expect(sameColor(pill!, soft)).toBe(true);
    expect(sameColor(card!, soft)).toBe(true);
  });

  it.each(UI_LOCALES)(
    "%s: the pill and card are translated, and fit 320 px without scrolling",
    async (locale) => {
      harness.locale = locale;
      harness.weather.mockResolvedValue(weatherAnswer(weatherData()));
      const page = await render(<Home />);
      await settle();
      const t = createT(locale);
      const pill = byId(page, "weather-pill");
      const card = byId(page, "weather-card");
      expect(pill).not.toBeNull();
      expect(card).not.toBeNull();
      const label = pill!.getAttribute("aria-label") ?? "";
      expect(label).toContain(t("weather.title"));
      expect(label).toContain("31°");
      expect(label).toContain(t("weather.conditions.partly_cloudy"));
      const text = card!.textContent ?? "";
      expect(text).toContain(t("weather.cardTitle"));
      expect(text).toContain(t("weather.feelsLike", { temp: "36" }));
      expect(text).toContain(t("weather.conditions.partly_cloudy"));
      expect(text).toContain(
        t("weather.rain.later", {
          from: t("weather.hour", { hour: "18" }),
          to: t("weather.hour", { hour: "20" }),
        }),
      );
      expect(text).toContain(
        t("weather.windLine", {
          from: t("weather.windFrom.e"),
          speed: "14",
        }),
      );
      expect(text).toContain(t("weather.see"));
      expect(text).toContain(t("weather.updatedAt", { time: "14:05" }));
      const dayName = new Intl.DateTimeFormat(locale, {
        weekday: "short",
        timeZone: ZONE,
      }).format(new Date(Date.UTC(2026, 11, 28, 12)));
      const firstDay = byId(card!, "weather-day-0");
      expect(firstDay).not.toBeNull();
      expect(firstDay!.textContent).toContain(dayName);

      const name = page.querySelector("h1")!;
      const header = name.parentElement!;
      expect(getComputedStyle(header).flexDirection).toBe("row");
      expect(getComputedStyle(header).flexWrap).not.toBe("wrap");
      const nameStyle = getComputedStyle(name);
      expect(Number(nameStyle.flexShrink)).toBeGreaterThanOrEqual(1);
      expect(nameStyle.minWidth).toBe("0px");

      const grid = byId(card!, "weather-hours-grid");
      expect(grid).not.toBeNull();
      const columns = all(grid!, '[data-testid^="weather-hour-"]').filter(
        (column) => /^weather-hour-\d$/.test(column.dataset.testid ?? ""),
      );
      expect(columns).toHaveLength(5);
      for (const column of columns) {
        const style = getComputedStyle(column);
        expect(style.minWidth).toBe("0px");
        expect(Number(style.flexShrink)).toBe(1);
        expect(Number(style.flexGrow)).toBeGreaterThanOrEqual(1);
      }
      expect(page.innerHTML).not.toMatch(/\{\{|(?:weather|home|nav)\.[a-z]/i);
    },
  );
});

describe("bottom bar", () => {
  it("links the four pages and marks the one that is open", async () => {
    harness.pathname = "/en/places/praia-da-ponta-norte";
    const page = await render(<BottomBar />);
    expect(hrefs(page)).toEqual([
      "/en",
      "/en/places",
      "/en/widgets/transport",
      "/en/widgets/local-services",
    ]);
    const current = page.querySelectorAll('[aria-current="page"]');
    expect([...current].map((a) => a.textContent)).toEqual(["Places"]);
    expect(page.querySelector("nav, [role=navigation]")).not.toBeNull();
  });

  it("leaves out what the destination doesn't have", async () => {
    harness.widgets = ["places", "trails"];
    expect(hrefs(await render(<BottomBar />))).toEqual(["/en", "/en/places"]);
  });

  it("waits until a language is chosen", async () => {
    harness.pathname = "/";
    expect((await render(<BottomBar />)).textContent).toBe("");
  });
});
