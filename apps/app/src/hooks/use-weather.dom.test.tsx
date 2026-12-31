// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@guia-la/api-client";
import type { WeatherData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";

/**
 * The forecast on a page left open (issue #228). Failure classes served: old
 * numbers shown as current, an hour taken from the phone's clock, and a
 * forecast that is still valid thrown away because one read failed.
 */

const harness = vi.hoisted(() => ({
  weather: vi.fn(),
  time: vi.fn(),
  api: true,
}));
vi.mock("@/data/api", () => ({
  hasApi: () => harness.api,
  readServerTime: () => harness.time(),
  readWeather: () => harness.weather(),
}));

const { useServerClock } = await import("./use-server-clock");
const { useWeather } = await import("./use-weather");

const ZONE = "America/Belem";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const TICK = 15_000;
const at = (iso: string) => Date.parse(iso);
/** 14:20 on the island. */
const START = at("2026-12-27T17:20:00Z");

/** How far the phone's clock is from the server's. */
let wrong = 0;
const serverNow = () => Date.now() - wrong;

/** An answer made now, with 25 hours, valid until 3 h after its fetch. */
function forecast(fetched = serverNow()): ApiResult<WeatherData> {
  const first = Math.floor(serverNow() / HOUR) * HOUR;
  const iso = (time: number) => new Date(time).toISOString();
  const local = (time: number) => iso(time - 3 * HOUR);
  return {
    ok: true,
    data: {
      data_available: true,
      timezone: ZONE,
      local_date: local(serverNow()).slice(0, 10),
      source: {
        name: "Synthetic weather",
        url: "https://example.org/weather",
        license: "CC BY 4.0",
        license_url: "https://example.org/license",
      },
      fetched_at: iso(fetched),
      expires_at: iso(fetched + 3 * HOUR),
      hours: Array.from({ length: 25 }, (_, i) => ({
        at: iso(first + i * HOUR),
        local_time: local(first + i * HOUR).slice(11, 16),
        temp_c: 30,
        feels_c: 34,
        humidity: 74,
        wind_kmh: 14,
        wind_deg: 90,
        code: 2,
        rain_chance: 10,
        uv: 5,
        is_day: true,
      })),
      days: [],
    },
    meta: {
      destination: "cotijuba",
      locale: "en",
      fallback: false,
      generated_at: iso(serverNow()),
      source: "d1",
      valid_until: null,
      cache: "public-short",
    },
  };
}
/** What the client answers when the phone is offline: it doesn't reject. */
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

function Probe() {
  const weather = useWeather(useServerClock(ZONE));
  return (
    <>
      <output>
        {weather.status === "ready"
          ? `ready ${weather.hour.local_time} ${new Date(weather.now).toISOString()}`
          : weather.status}
      </output>
      {weather.status === "unavailable" && <button onClick={weather.retry} />}
    </>
  );
}

let handle: ReturnType<typeof renderWithTheme> | undefined;
const shown = () => handle?.container.querySelector("output")?.textContent;
async function settle() {
  for (let i = 0; i < 6; i += 1) await act(async () => {});
}
async function open(phoneIs = 0, start = START) {
  wrong = phoneIs;
  vi.setSystemTime(start + phoneIs);
  handle = renderWithTheme(<Probe />);
  await settle();
}
/** Time goes by, in the clock's own ticks, for both ways of counting it. */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += TICK) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TICK);
    });
  }
  await settle();
}
const offline = () => {
  harness.weather.mockResolvedValue(OFFLINE);
  harness.time.mockRejectedValue(new Error("network error"));
};
const retry = async () => {
  await act(async () => handle!.container.querySelector("button")!.click());
  await settle();
};
/** The phone's signal goes or comes back on the open page. */
const signal = async (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  await act(async () => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
};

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
  vi.spyOn(console, "warn").mockImplementation(() => {});
  harness.api = true;
  harness.weather.mockReset().mockImplementation(async () => forecast());
  harness.time.mockReset().mockImplementation(async () => serverNow());
});
afterEach(() => {
  handle?.unmount();
  handle = undefined;
  wrong = 0;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const PHONES = [
  ["right", 0],
  ["five hours ahead", 5 * HOUR],
  ["five hours behind", -5 * HOUR],
] as const;

describe("useWeather", () => {
  it("is loading, then ready, after one read", async () => {
    let answer: (value: ApiResult<WeatherData>) => void = () => {};
    harness.weather.mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve)),
    );
    await open();
    expect(shown()).toBe("loading");
    await act(async () => answer(forecast()));
    await settle();
    expect(shown()).toBe("ready 14:00 2026-12-27T17:20:00.000Z");
    // The time's arrival is not a new hour.
    expect(harness.weather).toHaveBeenCalledTimes(1);
  });

  it.each(PHONES)(
    "shows the server's hour on a phone whose clock is %s",
    async (_, phoneIs) => {
      await open(phoneIs);
      expect(shown()).toBe("ready 14:00 2026-12-27T17:20:00.000Z");
    },
  );

  it.each(PHONES)(
    "uses the answer's own time while the server's is unknown, on a phone whose clock is %s",
    async (_, phoneIs) => {
      harness.time.mockRejectedValue(new Error("down"));
      await open(phoneIs);
      expect(shown()).toBe("ready 14:00 2026-12-27T17:20:00.000Z");
    },
  );

  it("reads again when the hour changes, and not before", async () => {
    await open();
    await pass(40 * MINUTE - TICK);
    expect(harness.weather).toHaveBeenCalledTimes(1);
    expect(shown()).toMatch(/^ready 14:00/);
    await pass(TICK);
    expect(harness.weather).toHaveBeenCalledTimes(2);
    expect(shown()).toMatch(/^ready 15:00/);
  });

  it.each<[string, () => void]>([
    ["with a forecast", () => {}],
    [
      "without one, before the first was stored",
      () =>
        harness.weather.mockResolvedValueOnce({
          ...forecast(),
          data: {
            data_available: false,
            reason: "no_forecast",
            timezone: ZONE,
            local_date: "2026-12-27",
            last_good_fetch_at: null,
          },
        }),
    ],
  ])(
    "reads again at 20 past, when the job of 17 past is done, %s",
    async (_, before) => {
      vi.setSystemTime(START - 15 * MINUTE);
      before();
      await open(0, START - 15 * MINUTE);
      await pass(15 * MINUTE - TICK);
      expect(harness.weather).toHaveBeenCalledTimes(1);
      await pass(TICK);
      expect(harness.weather).toHaveBeenCalledTimes(2);
      expect(shown()).toBe("ready 14:00 2026-12-27T17:20:00.000Z");
    },
  );

  it.each([
    ["the phone is offline", () => harness.weather.mockResolvedValue(OFFLINE)],
    [
      "the read fails",
      () => harness.weather.mockRejectedValue(new Error("down")),
    ],
  ])("takes the new hour from the forecast it has when %s", async (_, fail) => {
    await open();
    fail();
    await pass(40 * MINUTE);
    expect(harness.weather).toHaveBeenCalledTimes(2);
    expect(shown()).toMatch(/^ready 15:00/);
  });

  it("keeps a valid forecast over midnight in Belem when the read fails", async () => {
    await open(0, at("2026-12-28T02:20:00Z"));
    expect(shown()).toMatch(/^ready 23:00/);
    offline();
    await pass(40 * MINUTE);
    expect(harness.weather.mock.calls.length).toBeGreaterThan(1);
    expect(shown()).toBe("ready 00:00 2026-12-28T03:00:00.000Z");
  });

  it.each(PHONES)(
    "ends after expires_at on a page left open offline, on a phone whose clock is %s",
    async (_, phoneIs) => {
      // Fetched at 11:50, so it may be shown until 14:50 and not longer.
      harness.weather.mockImplementation(async () =>
        forecast(START - 2.5 * HOUR),
      );
      await open(phoneIs);
      offline();
      await pass(30 * MINUTE);
      expect(shown()).toBe("ready 14:00 2026-12-27T17:50:00.000Z");
      expect(harness.weather).toHaveBeenCalledTimes(1);
      await pass(TICK);
      expect(shown()).toBe("unavailable");
      expect(harness.weather).toHaveBeenCalledTimes(2);
      // It doesn't come back with the next hour either.
      await pass(10 * MINUTE);
      expect(shown()).toBe("unavailable");
    },
  );

  it("goes on with the new forecast when the old one expires", async () => {
    harness.weather.mockImplementationOnce(async () =>
      forecast(START - 2.5 * HOUR),
    );
    await open();
    await pass(30 * MINUTE + TICK);
    expect(harness.weather).toHaveBeenCalledTimes(2);
    expect(shown()).toMatch(/^ready 14:00/);
  });

  it("shows no answer that had expired when it came", async () => {
    harness.weather.mockImplementation(async () =>
      forecast(START - 3 * HOUR - 1),
    );
    await open();
    expect(shown()).toBe("unavailable");
  });

  it("drops the forecast when the time is lost and nothing answers", async () => {
    await open();
    expect(shown()).toMatch(/^ready/);
    offline();
    // The phone slept: its clock moved on and the steady count did not.
    vi.setSystemTime(Date.now() + 4 * HOUR);
    await pass(TICK);
    expect(shown()).toBe("unavailable");
  });

  it.each<[string, () => void]>([
    ["the read fails", () => harness.weather.mockRejectedValue(new Error())],
    ["the phone is offline", () => harness.weather.mockResolvedValue(OFFLINE)],
    [
      "the server has no forecast",
      () =>
        harness.weather.mockResolvedValue({
          ...forecast(),
          data: {
            data_available: false,
            reason: "stale",
            timezone: ZONE,
            local_date: "2026-12-27",
            last_good_fetch_at: null,
          },
        }),
    ],
    [
      "the forecast doesn't hold the present hour",
      () => {
        const answer = forecast();
        if (answer.ok && answer.data.data_available)
          answer.data.hours = answer.data.hours.slice(1);
        harness.weather.mockResolvedValue(answer);
      },
    ],
  ])("is unavailable when %s, until a retry works", async (_, fail) => {
    vi.setSystemTime(START);
    fail();
    await open();
    expect(shown()).toBe("unavailable");
    harness.weather.mockImplementation(async () => forecast());
    await retry();
    expect(shown()).toMatch(/^ready 14:00/);
  });

  it("drops the forecast at once when the signal goes, and reads again when it is back", async () => {
    await open();
    expect(shown()).toMatch(/^ready 14:00/);
    // The API goes on answering here: the signal alone must decide.
    await signal(false);
    expect(shown()).toBe("unavailable");
    await retry();
    expect(shown()).toBe("unavailable");
    const reads = harness.weather.mock.calls.length;
    await signal(true);
    await settle();
    expect(harness.weather).toHaveBeenCalledTimes(reads + 1);
    expect(shown()).toMatch(/^ready 14:00/);
  });

  it("is unavailable, and asks nothing, in a build without an API", async () => {
    harness.api = false;
    await open();
    expect(shown()).toBe("unavailable");
    expect(harness.weather).not.toHaveBeenCalled();
  });
});
