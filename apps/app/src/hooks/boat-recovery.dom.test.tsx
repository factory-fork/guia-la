// @vitest-environment happy-dom
import { act } from "react";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BoatRouteData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { readBoatRoute } from "../data/api";
import { useBoatRead } from "./use-boat-read";

const build = vi.hoisted(() => ({
  extra: {
    appEnv: "development",
    appVariant: "cotijuba-web",
    destinationId: "cotijuba",
    apiUrl: "https://guide.example.test",
  },
}));
vi.mock("expo-router", () => ({ useIsFocused: () => true }));

vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { extra: build.extra };
    },
  },
}));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "web" },
}));

const ROUTE_ID = "r-0123456789abcdef";
const ORIGIN = "https://guide.example.test";
const priced = (fare: number) =>
  ({
    data_available: true,
    timezone: "America/Belem",
    local_date: "2026-12-24",
    route: {
      route_id: ROUTE_ID,
      route_from: "Synthetic Pier A",
      route_to: "Synthetic Pier B",
    },
    schedules: [
      {
        schedule_id: "synthetic",
        operator: "Synthetic Ferry",
        days: ["thu"],
        departures: ["14:00"],
        valid_from: "2026-01-01",
        valid_until: "2027-01-01",
        validity: "current",
        exceptions: [],
        source: "Synthetic",
        source_url: "https://example.test",
        checked_at: "2026-12-01T12:00:00.000Z",
        license: "CC0-1.0",
        fares: {
          source: "Synthetic",
          checkedAt: "2026-12-01",
          validUntil: "2027-01-01",
          holidayCoverage: { from: "2026-01-01", until: "2027-01-01" },
          holidayDates: [],
          rates: { weekday: fare, saturday: fare, sunday: fare, holiday: fare },
        },
      },
    ],
    days: [
      {
        local_date: "2026-12-24",
        weekday: "thu",
        day: "today",
        exception: false,
        departures: [],
      },
    ],
  }) as unknown as BoatRouteData;

function workerFetch(network: (request: Request) => Promise<Response>) {
  const handlers = new Map<string, (event: any) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: string) => entries.get(key)?.clone(),
    put: async (key: string, value: Response) => {
      entries.set(key, value);
    },
    keys: async () => [],
  };
  const caches = {
    open: async () => cache,
    match: async () => undefined,
    keys: async () => [],
    delete: async () => true,
  };
  runInNewContext(readFileSync("tools/offline/sw.js", "utf8"), {
    self: {
      location: new URL(ORIGIN),
      addEventListener: (name: string, fn: (event: any) => void) =>
        handlers.set(name, fn),
    },
    caches,
    fetch: network,
    Request,
    Response,
    Headers,
    URL,
    setTimeout,
    clearTimeout,
    console,
  });
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input), ORIGIN), init);
    let result: Promise<Response> | undefined;
    handlers.get("fetch")!({
      request,
      respondWith: (promise: Promise<Response>) => {
        result = promise;
      },
      waitUntil: () => {},
    });
    return result ?? network(request);
  };
}
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
function Read() {
  const { state } = useBoatRead(ROUTE_ID, () => readBoatRoute(ROUTE_ID));
  return (
    <output>
      {state.status === "loaded" ? JSON.stringify(state.data) : state.status}
    </output>
  );
}
/** In steps, because React holds back the reads of one `act` until its end. */
async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 1000)
    await act(async () => vi.advanceTimersByTimeAsync(Math.min(left, 1000)));
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["503", "slow"] as const)(
  "recovers prices after an online %s saved-timetable fallback without navigation",
  async (failure) => {
    let calls = 0;
    let broken = false;
    vi.stubGlobal(
      "fetch",
      workerFetch(async () => {
        calls++;
        if (broken && failure === "503")
          return response(
            {
              error: {
                code: "unavailable",
                reason: "unavailable",
                message: "try later",
                requestId: "synthetic",
              },
            },
            503,
          );
        if (broken && failure === "slow")
          return new Promise<Response>(() => {});
        const data = priced(calls === 1 ? 111 : 222);
        return response({
          data,
          meta: {
            destination: "cotijuba",
            locale: "en",
            fallback: false,
            generated_at: "2026-12-24T09:00:00Z",
            source: "seed",
            // The reader takes the price deadline from here: 1 s, then 60 s.
            valid_until:
              calls === 1 ? "2026-12-24T09:00:01Z" : "2026-12-24T09:01:00Z",
            cache: "public-short",
          },
        });
      }),
    );
    const view = renderWithTheme(<Read />);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(view.container.textContent).toContain('"weekday":111');
    broken = true;
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    // Past the first retry, which fails too.
    await advance(39_000);
    expect(view.container.textContent).toContain("14:00");
    expect(view.container.textContent).not.toContain('"fares"');
    broken = false;
    await advance(10_000);
    expect(calls).toBeGreaterThan(2);
    expect(view.container.textContent).toContain("14:00");
    expect(view.container.textContent).toContain('"weekday":222');
    view.unmount();
  },
);
