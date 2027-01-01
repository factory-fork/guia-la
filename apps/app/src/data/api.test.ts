import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
  LocalServiceData,
  TideData,
  WeatherData,
} from "@guia-la/contracts";

import {
  getApiClient,
  hasApi,
  listLocalServices,
  readBoatRoute,
  readBoatSchedules,
  readNextBoats,
  readServerTime,
  readTides,
  readWeather,
} from "./api";

/**
 * The app's API seam (spec mvp-cotijuba 3, 4): one client for the build and
 * one reader per boat read. The build's config stands in for what Expo
 * publishes as `expo.extra`, and a settable `Platform.OS` stands in for the
 * platform. The real address rule, client and contracts run under them: every
 * assertion reads the request a reader made or what it settled to.
 */

// The build's config as Expo publishes it; each test sets its own.
const build = vi.hoisted(() => ({ extra: {} as Record<string, unknown> }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { extra: build.extra };
    },
  },
}));

// api.ts tells web (same origin) from native (no API without APP_API_URL) by
// Platform.OS.
const platform = vi.hoisted(() => ({ os: "web" }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return platform.os;
    },
  },
}));

const EXTRA = {
  appEnv: "development",
  appVariant: "cotijuba-web",
  destinationId: "cotijuba",
  apiUrl: "https://api.example.test",
};

const ROUTE_ID = "r-0123456789abcdef";
const META = {
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: "2026-12-23T12:00:00.000Z",
  source: "seed",
  valid_until: null,
  cache: "public-short",
} as const;

// Synthetic answers in the contracts' shapes. Every name is made up, and the
// client validates each answer, so a wrong shape fails the read here.
const PROVENANCE = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const LEG = {
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
};

const NEXT: BoatProvenanceData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  departures: [
    {
      ...LEG,
      ...PROVENANCE,
      schedule_id: "fx-boat-002",
      operator: "Synthetic River Line",
      departs_at: "2026-12-23T17:00:00.000Z",
      local_date: "2026-12-23",
      local_time: "14:00",
      day: "today",
    },
  ],
  next_service_date: null,
};

const SCHEDULE: BoatSchedulePayload = {
  schedule_id: "fx-boat-002",
  operator: "Synthetic River Line",
  days: ["sat", "sun"],
  departures: ["08:00", "14:00"],
  valid_from: "2026-01-05",
  valid_until: "2026-12-20",
  validity: "current",
  exceptions: [],
  ...PROVENANCE,
};

const SCHEDULES: BoatScheduleListData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  routes: [{ route_id: ROUTE_ID, ...LEG, schedules: [SCHEDULE] }],
};

const ROUTE: BoatRouteData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  route: { route_id: ROUTE_ID, ...LEG },
  schedules: [SCHEDULE],
  days: [
    {
      local_date: "2026-12-23",
      weekday: "wed",
      day: "today",
      exception: false,
      departures: [
        {
          schedule_id: "fx-boat-002",
          operator: "Synthetic River Line",
          local_time: "14:00",
          departs_at: "2026-12-23T17:00:00.000Z",
          departed: false,
        },
      ],
    },
  ],
};

// A synthetic tide day and directory in the contracts' shapes (spec
// mvp-cotijuba 7); every name is made up.
const TIDE_DAY: TideData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  source: "Synthetic Harbour Office tide table",
  station_id: "synthetic-station-01",
  series: {
    fetched_at: "2026-11-01T12:00:00.000Z",
    valid_from: "2026-12-01T03:00:00.000Z",
    valid_until: "2026-12-31T02:59:59.000Z",
  },
  points: [
    { at: "2026-12-23T15:00:00.000Z", local_time: "12:00", height_m: 1.2 },
  ],
};

/** The server says why it has no curve and sends no point at all. */
const TIDE_UNAVAILABLE: TideData = {
  data_available: false,
  reason: "no_series",
  timezone: "America/Belem",
  local_date: "2026-12-23",
  last_good_fetch_at: null,
};

// A synthetic forecast in the contract's shape (issue #228).
const WEATHER: WeatherData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  source: {
    name: "Synthetic weather",
    url: "https://example.org/weather",
    license: "CC0 1.0",
    license_url: "https://example.org/license",
  },
  fetched_at: "2026-12-23T11:30:00.000Z",
  expires_at: "2026-12-23T14:30:00.000Z",
  hours: [
    {
      at: "2026-12-23T12:00:00.000Z",
      local_time: "09:00",
      temp_c: 28.4,
      feels_c: 32.1,
      humidity: 80,
      wind_kmh: 12.3,
      wind_deg: 90,
      code: 2,
      rain_chance: 10,
      uv: 4.5,
      is_day: true,
    },
  ],
  days: [],
};
const WEATHER_UNAVAILABLE: WeatherData = {
  data_available: false,
  reason: "stale",
  timezone: "America/Belem",
  local_date: "2026-12-23",
  last_good_fetch_at: "2026-12-23T08:00:00.000Z",
};

const SERVICES: LocalServiceData[] = [
  {
    id: "fx-svc-001",
    slug: "synthetic-pier-stand",
    category_id: "moto-taxi",
    name: {
      value: "Synthetic Pier Stand (fictitious)",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    summary: {
      value: "Fictitious stand near the pier, for tests only.",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    // The placeholder area code (00) is no real line's.
    contact: { phone: "(00) 0000-0001", email: null },
    source: "Synthetic Fixture Desk",
    source_url: "https://fixtures.example.invalid/cotijuba/services",
    license: "CC0-1.0",
    checked_at: "2026-12-01T12:00:00.000Z",
  },
  {
    id: "fx-svc-002",
    slug: "synthetic-village-stand",
    category_id: "moto-taxi",
    name: {
      value: "Synthetic Village Stand (fictitious)",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    summary: {
      value: "Fictitious record with no published contact.",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    contact: null,
    source: "Synthetic Fixture Desk",
    source_url: "https://fixtures.example.invalid/cotijuba/services",
    license: "CC0-1.0",
    checked_at: "2026-11-20T12:00:00.000Z",
  },
];

const READERS = [
  ["next boats", () => readNextBoats()],
  ["schedule list", () => readBoatSchedules()],
  ["one route", () => readBoatRoute(ROUTE_ID)],
] as const;

const fetchMock =
  vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();

/** A successful answer: the data in the API's success envelope. */
function answer(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ data, meta: META }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The API's error envelope, as an answer that did not succeed. */
function refusal(status: number, code = "not_found"): Response {
  return new Response(
    JSON.stringify({
      error: {
        code,
        reason: code,
        message: "no destination",
        requestId: "req-1",
      },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

/** The URL of the one request a read made. */
function requestedUrl(): string {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  return String(fetchMock.mock.calls[0]?.[0]);
}

beforeEach(() => {
  build.extra = { ...EXTRA };
  platform.os = "web";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api client of the build", () => {
  it("reads through the API address the build publishes", async () => {
    expect(hasApi()).toBe(true);
    fetchMock.mockResolvedValue(answer(NEXT));

    await readNextBoats();

    expect(requestedUrl()).toMatch(/^https:\/\/api\.example\.test\//);
  });

  it("joins a published address that ends in a slash to the route without a gap", async () => {
    build.extra.apiUrl = "https://api.example.test/";
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await readBoatSchedules();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/schedules",
    );
  });

  it("is null when the build has no API: APP_API_URL is unset on native", () => {
    delete build.extra.apiUrl;
    platform.os = "ios";

    expect(getApiClient()).toBeNull();
    expect(hasApi()).toBe(false);
  });

  it("reads from the page's own origin on web when APP_API_URL is unset", async () => {
    delete build.extra.apiUrl;
    platform.os = "web";
    fetchMock.mockResolvedValue(answer(NEXT));

    await readNextBoats();

    expect(requestedUrl()).toBe(
      "/v1/destinations/cotijuba/boats/next?provenance=1&details=1",
    );
  });

  it("is still the web build when react-native-web renders outside a browser, as a static export does", async () => {
    // Platform.OS is "ssr" wherever react-native-web finds no window. The
    // exported page is that web build, so it has the API the hydrated page
    // has, and its raw HTML holds the loading state (spec mvp-cotijuba 6).
    delete build.extra.apiUrl;
    platform.os = "ssr";

    expect(hasApi()).toBe(true);

    fetchMock.mockResolvedValue(answer(SCHEDULES));
    await readBoatSchedules();
    expect(requestedUrl()).toBe("/v1/destinations/cotijuba/boats/schedules");
  });
});

describe("server time", () => {
  it("is the API's own, and never from a saved answer", async () => {
    fetchMock.mockResolvedValue(
      answer({
        commit: "0123456",
        builtAt: "2026-12-23T11:00:00.000Z",
        migrationHash: "synthetic",
      }),
    );
    expect(await readServerTime()).toBe(Date.parse(META.generated_at));
    expect(requestedUrl()).toBe("https://api.example.test/v1/meta/build");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" });
  });

  it("rejects when the API doesn't answer", async () => {
    fetchMock.mockResolvedValue(refusal(404));
    await expect(readServerTime()).rejects.toThrow("API 404");
  });
});

describe("boat readers", () => {
  it("bounds the quote by the server interval including request latency", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    try {
      fetchMock.mockImplementationOnce(async () => {
        clock.mockReturnValue(350);
        return Response.json({
          data: {
            ...NEXT,
            departures: [{ ...NEXT.departures[0], fareCentavos: 1234 }],
          },
          meta: { ...META, valid_until: "2026-12-23T12:00:01.000Z" },
        });
      });
      expect(await readNextBoats()).toMatchObject({ fareDeadline: 1100 });
    } finally {
      clock.mockRestore();
    }
  });

  it("reads the next boats for the build's destination and asks for their provenance", async () => {
    // The card shows a source and a checked date only when the answer carries
    // them (spec mvp-cotijuba 5).
    fetchMock.mockResolvedValue(answer(NEXT));

    await expect(readNextBoats()).resolves.toEqual(NEXT);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/next?provenance=1&details=1",
    );
  });

  it("reads the schedule list for the build's destination", async () => {
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await expect(readBoatSchedules()).resolves.toEqual(SCHEDULES);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/boats/schedules",
    );
  });

  it("reads one route of the build's destination by its id", async () => {
    fetchMock.mockResolvedValue(answer(ROUTE));

    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual(ROUTE);

    expect(requestedUrl()).toBe(
      `https://api.example.test/v1/destinations/cotijuba/boats/routes/${ROUTE_ID}?details=1`,
    );
  });

  it("reads for the destination the build serves", async () => {
    build.extra.destinationId = "serra";
    fetchMock.mockResolvedValue(answer(SCHEDULES));

    await readBoatSchedules();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/serra/boats/schedules",
    );
  });
});

describe("tide reader", () => {
  it("reads the tides whole, for the build's destination, and asks for details", async () => {
    // The whole result, envelope included: the tide screen compares
    // meta.valid_until with now and drops a curve that expired, so the reader
    // must not cut the answer down to its data.
    fetchMock.mockResolvedValue(answer(TIDE_DAY));

    await expect(readTides()).resolves.toEqual({
      ok: true,
      data: TIDE_DAY,
      meta: META,
    });

    // details=1 opts in to fields the previous release does not know.
    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/tides?details=1",
    );
  });

  it("reads for the destination the build serves", async () => {
    build.extra.destinationId = "serra";
    fetchMock.mockResolvedValue(answer(TIDE_DAY));

    await readTides();

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/serra/tides?details=1",
    );
  });

  it("keeps an unavailable answer whole: its reason is what the screen shows", async () => {
    fetchMock.mockResolvedValue(answer(TIDE_UNAVAILABLE));

    await expect(readTides()).resolves.toEqual({
      ok: true,
      data: TIDE_UNAVAILABLE,
      meta: META,
    });
  });

  it("settles a failed answer as the result instead of rejecting: the screen shows its own error and retry", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(refusal(404)));

    await expect(readTides()).resolves.toEqual({
      ok: false,
      status: 404,
      error: {
        code: "not_found",
        reason: "not_found",
        message: "no destination",
        requestId: "req-1",
      },
    });
  });

  it("settles a request that never reached the API as a failure, not as a rejection", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(readTides()).resolves.toEqual({
      ok: false,
      status: 0,
      error: {
        code: "internal_error",
        reason: "internal_error",
        message: "network error",
        requestId: "unknown",
      },
    });
  });

  // An open tab or an installed app can be newer than the API after a
  // rollback, and the previous offline worker still holds the tides under
  // the address without the key. Both ask once more without details=1.
  describe("when details=1 cannot be answered", () => {
    const TIDES = "https://api.example.test/v1/destinations/cotijuba/tides";
    const urls = () => fetchMock.mock.calls.map((call) => String(call[0]));

    it("asks once more without it when the API refuses the key", async () => {
      fetchMock
        .mockResolvedValueOnce(refusal(400, "bad_request"))
        .mockResolvedValueOnce(answer(TIDE_DAY));

      await expect(readTides()).resolves.toEqual({
        ok: true,
        data: TIDE_DAY,
        meta: META,
      });

      expect(urls()).toEqual([TIDES + "?details=1", TIDES]);
    });

    it("asks once more without it when there is no answer at all", async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(answer(TIDE_DAY));

      await expect(readTides()).resolves.toEqual({
        ok: true,
        data: TIDE_DAY,
        meta: META,
      });

      expect(urls()).toEqual([TIDES + "?details=1", TIDES]);
    });

    it.each([
      [
        "the API refuses the key",
        () => Promise.resolve(refusal(400, "bad_request")),
      ],
      [
        "there is no answer at all",
        () => Promise.reject(new TypeError("Failed to fetch")),
      ],
    ])(
      "returns the second failure as the result when %s and the plain request fails too",
      async (_name, first) => {
        fetchMock
          .mockImplementationOnce(first)
          .mockRejectedValueOnce(new TypeError("Failed to fetch"));

        // The read answered a failure before, so it must not throw now.
        await expect(readTides()).resolves.toEqual({
          ok: false,
          status: 0,
          error: {
            code: "internal_error",
            reason: "internal_error",
            message: "network error",
            requestId: "unknown",
          },
        });

        expect(urls()).toHaveLength(2);
      },
    );

    it("does not ask again after a 500", async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(refusal(500, "internal_error")),
      );

      await expect(readTides()).resolves.toMatchObject({
        ok: false,
        status: 500,
      });

      expect(urls()).toEqual([TIDES + "?details=1"]);
    });
  });

  // The previous offline worker gives up on a stalled connection only when it
  // saved the very address it is asked for. It never saved the one with
  // details=1, so the page looks at the saved answers itself, before the
  // screen gives up at 5 seconds.
  describe("when the connection stalls", () => {
    const TIDES = "https://api.example.test/v1/destinations/cotijuba/tides";
    const saved = new Map<string, Response>();
    const madeAt = (generated_at: string, data: TideData = TIDE_DAY) =>
      Response.json({ data, meta: { ...META, generated_at } });
    const settled = async (ms: number) => {
      const onSettled = vi.fn();
      const read = readTides();
      void read.then(onSettled);
      await vi.advanceTimersByTimeAsync(ms);
      return onSettled.mock.calls[0]?.[0] as unknown;
    };

    beforeEach(() => {
      vi.useFakeTimers();
      saved.clear();
      vi.stubGlobal("caches", {
        match: vi.fn((url: string) => Promise.resolve(saved.get(url)?.clone())),
      });
      fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("opens the answer that the previous release saved, before the screen gives up", async () => {
      saved.set(TIDES, madeAt("2026-12-23T09:00:00.000Z"));

      expect(await settled(4_900)).toMatchObject({ ok: true, data: TIDE_DAY });
      // No second request on a connection that is already too slow.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("opens the newest answer when both addresses are saved", async () => {
      const newest = "2026-12-23T11:00:00.000Z";
      saved.set(TIDES, madeAt("2026-12-23T09:00:00.000Z"));
      saved.set(TIDES + "?details=1", madeAt(newest));
      expect(await settled(4_900)).toMatchObject({
        meta: { generated_at: newest },
      });

      saved.set(TIDES, madeAt("2026-12-23T11:30:00.000Z"));
      expect(await settled(4_900)).toMatchObject({
        meta: { generated_at: "2026-12-23T11:30:00.000Z" },
      });
    });

    it("gives the network the time that the offline worker gives it", async () => {
      saved.set(TIDES, madeAt("2026-12-23T09:00:00.000Z"));
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(answer(TIDE_DAY)), 4_100);
          }),
      );

      expect(await settled(4_900)).toMatchObject({
        meta: { generated_at: META.generated_at },
      });
    });

    it("shows an answer that still arrives just before the screen gives up", async () => {
      saved.set(TIDES, madeAt("2026-12-23T09:00:00.000Z"));
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(answer(TIDE_DAY)), 4_600);
          }),
      );

      expect(await settled(4_900)).toMatchObject({
        meta: { generated_at: META.generated_at },
      });
    });

    it("doesn't open a saved answer that has expired: the screen can still ask again", async () => {
      vi.setSystemTime("2026-12-24T03:00:00.000Z");
      const until = (valid_until: string) =>
        Response.json({ data: TIDE_DAY, meta: { ...META, valid_until } });
      saved.set(TIDES, until("2026-12-24T03:00:00.000Z"));
      expect(await settled(4_900)).toBeUndefined();

      saved.set(TIDES, until("2026-12-25T03:00:00.000Z"));
      expect(await settled(4_900)).toMatchObject({ ok: true });
    });

    describe("after the API said what time it is", () => {
      const endsAt = "2026-12-24T03:00:00.000Z";
      beforeEach(async () => {
        saved.set(
          TIDES,
          Response.json({
            data: TIDE_DAY,
            meta: { ...META, valid_until: endsAt },
          }),
        );
        fetchMock.mockResolvedValueOnce(
          answer({
            commit: "0123456",
            builtAt: "2026-12-23T11:00:00.000Z",
            migrationHash: "synthetic",
          }),
        );
      });

      it.each([
        ["a day fast", "2026-12-24T12:00:00.000Z"],
        ["right", META.generated_at],
      ])(
        "opens the valid tides on a phone whose clock is %s",
        async (_name, phone) => {
          vi.setSystemTime(phone);
          await readServerTime();
          expect(await settled(4_900)).toMatchObject({ ok: true });
        },
      );

      it("skips the expired tides on a phone whose clock is a day slow", async () => {
        vi.setSystemTime("2026-12-22T12:00:00.000Z");
        await readServerTime();
        // 15 hours from the API's noon to the end of the answer.
        await vi.advanceTimersByTimeAsync(15 * 3_600_000);
        expect(await settled(4_900)).toBeUndefined();
      });

      it.each([
        [
          "took longer than the screen waits",
          "2026-12-24T12:00:00.000Z",
          6_000,
        ],
        ["arrived after the phone slept", META.generated_at, 1_000],
      ])("doesn't count on a time that %s", async (_name, phone, ms) => {
        vi.setSystemTime(phone);
        fetchMock.mockReset();
        fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
        fetchMock.mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              setTimeout(
                () =>
                  resolve(
                    answer({
                      commit: "0123456",
                      builtAt: "2026-12-23T11:00:00.000Z",
                      migrationHash: "synthetic",
                    }),
                  ),
                ms,
              );
            }),
        );
        const time = readServerTime();
        vi.setSystemTime("2026-12-24T12:00:00.000Z");
        await vi.advanceTimersByTimeAsync(ms);
        expect(await time).toBe(Date.parse(META.generated_at));

        expect(await settled(4_900)).toBeUndefined();
      });

      it("keeps the newer time when an older answer comes after it", async () => {
        const said = (generated_at: string) =>
          Response.json({
            data: {
              commit: "0123456",
              builtAt: "2026-12-23T11:00:00.000Z",
              migrationHash: "synthetic",
            },
            meta: { ...META, generated_at },
          });
        const after = (ms: number, generated_at: string) => () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(said(generated_at)), ms);
          });
        fetchMock.mockReset();
        fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
        fetchMock
          .mockImplementationOnce(after(4_000, "2026-12-24T02:59:52.000Z"))
          .mockImplementationOnce(after(1_000, "2026-12-24T02:59:55.000Z"));
        vi.setSystemTime("2026-12-24T02:59:52.000Z");
        const first = readServerTime();
        await vi.advanceTimersByTimeAsync(2_000);
        const second = readServerTime();
        await vi.advanceTimersByTimeAsync(2_000);
        await Promise.all([first, second]);

        // 4.7 seconds later it is past midnight by the newer time only.
        expect(await settled(4_900)).toBeUndefined();
      });

      it("doesn't count on that time after the phone slept", async () => {
        vi.setSystemTime(META.generated_at);
        await readServerTime();
        // The date goes on while a phone sleeps; the other count may not.
        vi.setSystemTime("2026-12-24T12:00:00.000Z");
        expect(await settled(4_900)).toBeUndefined();
      });
    });

    it("leaves the saved answers alone for a read that has to save one", async () => {
      const readToSave: (options: { saved: boolean }) => Promise<unknown> =
        readTides;
      saved.set(TIDES, madeAt("2026-12-23T09:00:00.000Z"));
      const onSettled = vi.fn();
      void readToSave({ saved: false }).then(onSettled);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(onSettled).not.toHaveBeenCalled();
    });

    it("keeps waiting for the network when nothing usable is saved", async () => {
      saved.set(TIDES, new Response("not json"));
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(answer(TIDE_DAY)), 6_000);
          }),
      );

      expect(await settled(6_100)).toMatchObject({ ok: true, data: TIDE_DAY });
    });

    it("keeps waiting where the browser has no saved answers to read", async () => {
      vi.stubGlobal("caches", undefined);
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(answer(TIDE_DAY)), 6_000);
          }),
      );

      expect(await settled(6_100)).toMatchObject({ ok: true, data: TIDE_DAY });
    });
  });
});

describe("weather reader", () => {
  it.each([
    ["a forecast", WEATHER],
    ["an unavailable answer", WEATHER_UNAVAILABLE],
  ])("reads %s whole, and sends no query key", async (_, data) => {
    // The envelope says when the answer was made: the page needs that time
    // while the server's own is unknown.
    fetchMock.mockResolvedValue(answer(data));
    await expect(readWeather()).resolves.toEqual({
      ok: true,
      data,
      meta: META,
    });
    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/weather",
    );
  });

  it("reads for the destination the build serves", async () => {
    build.extra.destinationId = "serra";
    fetchMock.mockResolvedValue(answer(WEATHER));
    await readWeather();
    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/serra/weather",
    );
  });

  it("never takes the forecast from the browser's saved answers", async () => {
    // The answer allows a minute of caching: without a connection the browser
    // would hand out the saved one, and the page would show its numbers.
    fetchMock.mockResolvedValue(answer(WEATHER));
    await readWeather();
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" });
  });

  it("settles a request that never reached the API as a failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(readWeather()).resolves.toMatchObject({
      ok: false,
      status: 0,
    });
  });

  it("rejects, and asks nothing, in a build with no API", async () => {
    delete build.extra.apiUrl;
    platform.os = "android";
    await expect(readWeather()).rejects.toThrow(/APP_API_URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("how many next boats a page asks for", () => {
  it.each([
    [undefined, "?provenance=1&details=1"],
    [20, "?provenance=1&details=1&limit=20"],
  ])("%s", async (limit, query) => {
    fetchMock.mockResolvedValue(answer(null));
    await readNextBoats(limit).catch(() => {});
    expect(requestedUrl()).toBe(
      `https://api.example.test/v1/destinations/cotijuba/boats/next${query}`,
    );
  });
});

describe("an API without the details key", () => {
  // After `launch:back` the release before this one answers again. It knows
  // no details key and refuses the whole request (400 bad_request). The boats
  // are still there, so the reader asks once more without the key.
  const BASE = "https://api.example.test/v1/destinations/cotijuba/boats";
  const urls = () => fetchMock.mock.calls.map((call) => String(call[0]));

  it.each([
    [undefined, "?provenance=1&details=1", "?provenance=1"],
    [3, "?provenance=1&details=1&limit=3", "?provenance=1&limit=3"],
  ])(
    "asks again for the next boats without it (%s)",
    async (limit, first, again) => {
      fetchMock
        .mockResolvedValueOnce(refusal(400, "bad_request"))
        .mockResolvedValueOnce(answer(NEXT));

      await expect(readNextBoats(limit)).resolves.toEqual(NEXT);

      expect(urls()).toEqual([BASE + "/next" + first, BASE + "/next" + again]);
    },
  );

  it("asks again for the route without it", async () => {
    fetchMock
      .mockResolvedValueOnce(refusal(400, "bad_request"))
      .mockResolvedValueOnce(answer(ROUTE));

    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual(ROUTE);

    expect(urls()).toEqual([
      `${BASE}/routes/${ROUTE_ID}?details=1`,
      `${BASE}/routes/${ROUTE_ID}`,
    ]);
  });

  it("opens a route saved by the previous release when the network is gone", async () => {
    // The previous worker is still in charge of the page: it saved the route
    // under the address without the key, and it matches whole addresses.
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(answer(ROUTE));

    // A deadline of 0 is an answer already due: the open page asks again,
    // so a short loss of network does not leave the prices out.
    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual({
      ...ROUTE,
      fareDeadline: 0,
    });

    expect(urls()).toEqual([
      `${BASE}/routes/${ROUTE_ID}?details=1`,
      `${BASE}/routes/${ROUTE_ID}`,
    ]);
  });

  it("distinguishes a marked saved route from identical live JSON", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: ROUTE, meta: META }), {
        headers: {
          "content-type": "application/json",
          "X-Guia-Saved-Route": "1",
        },
      }),
    );
    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual({
      ...ROUTE,
      fareDeadline: 0,
    });

    fetchMock.mockResolvedValueOnce(answer(ROUTE));
    await expect(readBoatRoute(ROUTE_ID)).resolves.toEqual(ROUTE);
  });

  it("fails as the network does when no route was saved either", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(readBoatRoute(ROUTE_ID)).rejects.toThrow("network error");
    expect(urls()).toHaveLength(2);
  });

  it("asks once more only: a second refusal is the read's failure", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(refusal(400, "bad_request")),
    );

    await expect(readBoatRoute(ROUTE_ID)).rejects.toThrow(
      "API 400 bad_request",
    );
    expect(urls()).toHaveLength(2);
  });

  it.each([
    [403, "forbidden"],
    [404, "not_found"],
    [422, "unprocessable"],
    [429, "rate_limited"],
  ])("does not ask again after %s %s", async (status, code) => {
    fetchMock.mockImplementation(() => Promise.resolve(refusal(status, code)));

    await expect(readBoatRoute(ROUTE_ID)).rejects.toThrow(
      `API ${status} ${code}`,
    );
    await expect(readNextBoats()).rejects.toThrow(`API ${status} ${code}`);
    // One request per read: neither was repeated.
    expect(urls()).toEqual([
      `${BASE}/routes/${ROUTE_ID}?details=1`,
      `${BASE}/next?provenance=1&details=1`,
    ]);
  });
});

describe("local services reader", () => {
  it("lists the published services for the build's destination, in the route's locale, up to 100", async () => {
    fetchMock.mockResolvedValue(answer(SERVICES));

    await expect(listLocalServices("en")).resolves.toEqual(SERVICES);

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/services?locale=en&limit=100",
    );
  });

  it("asks in the locale it is given", async () => {
    fetchMock.mockResolvedValue(answer(SERVICES));

    await listLocalServices("pt-BR");

    expect(requestedUrl()).toBe(
      "https://api.example.test/v1/destinations/cotijuba/services?locale=pt-BR&limit=100",
    );
  });

  it("answers an empty directory as an empty list, not as a failure", async () => {
    fetchMock.mockResolvedValue(answer([]));

    await expect(listLocalServices("en")).resolves.toEqual([]);
  });

  it("is a rejected read when a record is not the contract's shape", async () => {
    // A record without its provenance is not a service the screen may show.
    const noSource: Record<string, unknown> = { ...SERVICES[0] };
    Reflect.deleteProperty(noSource, "source");
    fetchMock.mockResolvedValue(answer([noSource]));

    await expect(listLocalServices("en")).rejects.toThrow(
      "200 internal_error: invalid response body",
    );
  });
});

describe("a failed answer", () => {
  it.each(READERS)(
    "rejects the read of the %s with the status, code and message",
    async (_name, read) => {
      fetchMock.mockImplementation(() => Promise.resolve(refusal(404)));

      await expect(read()).rejects.toThrow(
        "API 404 not_found: no destination (request req-1)",
      );
    },
  );

  it("is a rejected read when the request itself fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(readNextBoats()).rejects.toThrow(
      "0 internal_error: network error",
    );
  });

  it("is a rejected read when the body is not the contract's shape", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad Gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );

    await expect(readNextBoats()).rejects.toThrow(
      "502 internal_error: invalid response body",
    );
  });
});

describe("a build with no API", () => {
  it("rejects every reader, naming APP_API_URL, and makes no request", async () => {
    delete build.extra.apiUrl;
    platform.os = "android";

    for (const [, read] of READERS) {
      await expect(read()).rejects.toThrow(/APP_API_URL/);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects the tide and local services readers too, and makes no request", async () => {
    delete build.extra.apiUrl;
    platform.os = "android";

    await expect(readTides()).rejects.toThrow(/APP_API_URL/);
    await expect(listLocalServices("en")).rejects.toThrow(/APP_API_URL/);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
