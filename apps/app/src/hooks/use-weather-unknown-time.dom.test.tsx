// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

/**
 * Failure class served: a forecast shown for ever on a page that got it but
 * never learned the server's time, as when the phone went offline in between.
 */

const MINUTE = 60_000;
const TICK = 15_000;
const START = Date.parse("2026-12-27T17:20:00Z");
const iso = (time: number) => new Date(time).toISOString();
const hour = (at: string, local_time: string) => ({
  at,
  local_time,
  temp_c: 30,
  feels_c: 34,
  humidity: 74,
  wind_kmh: 14,
  wind_deg: 90,
  code: 2,
  rain_chance: 10,
  uv: 5,
  is_day: true,
});
const readWeather = vi.fn();
vi.mock("@/data/api", () => ({
  hasApi: () => true,
  readServerTime: () => Promise.reject(new Error("down")),
  readWeather: () => readWeather(),
}));
const { useWeather } = await import("./use-weather");

function Probe() {
  const weather = useWeather({ now: null, reads: "0" });
  return (
    <output>
      {weather.status === "ready" ? weather.hour.local_time : weather.status}
    </output>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("moves on and expires by the answer's own time, whatever the phone's clock", async () => {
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
  vi.setSystemTime(START - 300 * MINUTE);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  readWeather.mockRejectedValue(new Error("offline")).mockResolvedValueOnce({
    ok: true,
    data: {
      data_available: true,
      timezone: "America/Belem",
      local_date: "2026-12-27",
      source: {
        name: "Synthetic weather",
        url: "https://example.org/weather",
        license: "CC0 1.0",
        license_url: "https://example.org/license",
      },
      fetched_at: iso(START - 130 * MINUTE),
      expires_at: iso(START + 50 * MINUTE),
      hours: [
        hour("2026-12-27T17:00:00.000Z", "14:00"),
        hour("2026-12-27T18:00:00.000Z", "15:00"),
      ],
      days: [],
    },
    meta: { generated_at: iso(START) },
  });
  const { container, unmount } = renderWithTheme(<Probe />);
  const shown = () => container.querySelector("output")?.textContent;
  const pass = async (ms: number) => {
    for (let gone = 0; gone < ms; gone += TICK)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TICK);
      });
  };
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(shown()).toBe("14:00");
  await pass(40 * MINUTE);
  expect(shown()).toBe("15:00");
  await pass(10 * MINUTE);
  expect(shown()).toBe("15:00");
  await pass(TICK);
  expect(shown()).toBe("unavailable");
  unmount();
});
