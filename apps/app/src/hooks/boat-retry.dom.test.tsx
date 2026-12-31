// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoatRouteData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { readBoatRoute } from "../data/api";
import { useBoatRead } from "./use-boat-read";

/**
 * An open route whose answer has no current prices asks again by itself: after
 * growing delays, a limited number of times, and only while the page is
 * visible and online.
 */

const focus = vi.hoisted(() => ({ value: true }));
vi.mock("expo-router", () => ({ useIsFocused: () => focus.value }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "web" },
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        appEnv: "development",
        appVariant: "cotijuba-web",
        destinationId: "cotijuba",
        apiUrl: "https://guide.example.test",
      },
    },
  },
}));

type Route = BoatRouteData & { fareDeadline?: number };

const SOURCE = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const ROUTE_ID = "r-0123456789abcdef";

/** A route in the contract's shape; the client validates it. */
function route(fare?: number): BoatRouteData {
  return {
    data_available: true,
    timezone: "America/Belem",
    local_date: "2026-12-23",
    route: {
      route_id: ROUTE_ID,
      route_from: "Synthetic Pier A",
      route_to: "Synthetic Pier B",
    },
    schedules: [
      {
        schedule_id: "fx-boat-002",
        operator: "Synthetic River Line",
        days: ["wed"],
        departures: ["14:00"],
        valid_from: "2026-01-05",
        valid_until: "2026-12-31",
        validity: "current",
        exceptions: [],
        ...SOURCE,
        ...(fare !== undefined && {
          fares: {
            rates: { weekday: fare },
            source: "Synthetic fare table",
            checkedAt: "2026-12-01",
            validUntil: "2026-12-31",
          },
        }),
      },
    ],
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
            ...(fare !== undefined && { fareCentavos: fare }),
          },
        ],
      },
    ],
  };
}

/** What the reader makes of a saved timetable, and of a priced answer. */
const saved = (): Route => ({ ...route(), fareDeadline: 0 });
const priced = (fare: number, ms: number): Route => ({
  ...route(fare),
  fareDeadline: performance.now() + ms,
});

function Probe({
  read,
  input = "route",
}: {
  read: () => Promise<Route>;
  input?: string;
}) {
  const { state } = useBoatRead(input, read);
  return (
    <output>
      {state.status === "loaded" ? JSON.stringify(state.data) : state.status}
    </output>
  );
}

let hidden = false;
/** In steps, because React holds back the reads of one `act` until its end. */
async function advance(ms: number) {
  do {
    const step = Math.min(ms, 5_000);
    await act(async () => vi.advanceTimersByTimeAsync(step));
    ms -= step;
  } while (ms > 0);
}
const show = (visible: boolean) => {
  hidden = !visible;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const connect = (online: boolean) =>
  act(
    () => void window.dispatchEvent(new Event(online ? "online" : "offline")),
  );

beforeEach(() => {
  hidden = false;
  focus.value = true;
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    hidden ? "hidden" : "visible",
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The real tools/offline/sw.js in front of `network`, with an empty cache. */
function workerFetch(network: () => Promise<Response>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: string) => entries.get(key)?.clone(),
    put: async (key: string, value: Response) => void entries.set(key, value),
  };
  runInNewContext(readFileSync("tools/offline/sw.js", "utf8"), {
    self: {
      location: new URL("https://guide.example.test"),
      addEventListener: (name: string, handler: (event: unknown) => void) =>
        handlers.set(name, handler),
    },
    caches: { open: async () => cache },
    fetch: network,
    Response,
    Headers,
    URL,
    setTimeout,
    clearTimeout,
  });
  return (url: string, init?: RequestInit) =>
    new Promise<Response>((resolve) =>
      handlers.get("fetch")!({
        request: new Request(url, init),
        respondWith: resolve,
      }),
    );
}

/** A live answer whose prices last a minute. */
const live = (fare: number) =>
  Response.json({
    data: route(fare),
    meta: {
      destination: "cotijuba",
      locale: "en",
      fallback: false,
      generated_at: "2026-12-23T12:00:00.000Z",
      source: "seed",
      valid_until: "2026-12-23T12:01:00.000Z",
      cache: "no-store",
    },
  });

describe("through the offline worker and the reader", () => {
  it.each(["503", "slow"])(
    "brings the prices back after a %s answer, online all along",
    async (failure) => {
      const late: ((response: Response) => void)[] = [];
      const network = vi.fn(async () => live(1111));
      vi.stubGlobal("fetch", workerFetch(network));
      const view = renderWithTheme(
        <Probe read={() => readBoatRoute(ROUTE_ID)} />,
      );
      const text = () => view.container.textContent;
      await advance(0);
      expect(text()).toContain("1111");

      network.mockImplementation(() =>
        failure === "503"
          ? Promise.resolve(new Response("{}", { status: 503 }))
          : new Promise((resolve) => late.push(resolve)),
      );
      await advance(60_000);
      expect(network).toHaveBeenCalledTimes(2);
      // The worker gives a slow network four seconds.
      await advance(4_000);
      expect(text()).toContain("14:00");
      expect(text()).toContain('"fareDeadline":0');
      expect(text()).not.toContain("1111");

      network.mockImplementation(async () => live(2222));
      await advance(15_000);
      expect(network).toHaveBeenCalledTimes(3);
      expect(text()).toContain("14:00");
      expect(text()).toContain("2222");

      for (const resolve of late) resolve(live(3333));
      await advance(0);
      expect(text()).toContain("2222");
      expect(text()).not.toMatch(/1111|3333/);
      view.unmount();
    },
  );
});

describe("retry budget", () => {
  it.each([
    ["saved answers", () => Promise.resolve(saved())],
    ["failed refreshes", () => Promise.reject(new Error("down"))],
    ["reads that never end", () => new Promise<Route>(() => {})],
  ])("grows its delays and then stops, under %s", async (_, next) => {
    const read = vi.fn(next).mockResolvedValueOnce(saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    let calls = 1;
    for (const delay of [15_000, 30_000, 60_000, 120_000]) {
      await advance(delay - 1);
      expect(read).toHaveBeenCalledTimes(calls);
      await advance(1);
      expect(read).toHaveBeenCalledTimes((calls += 1));
    }
    await advance(3_600_000);
    expect(read).toHaveBeenCalledTimes(5);
    expect(view.container.textContent).toContain("14:00");
    view.unmount();
  });

  it("coalesces flapping connections and recovers after exhaustion", async () => {
    const read = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    for (const delay of [15_000, 30_000, 60_000, 120_000]) {
      for (let elapsed = 0; elapsed < delay; elapsed += 5_000) {
        connect(false);
        connect(true);
        await advance(Math.min(5_000, delay - elapsed));
      }
    }
    expect(read).toHaveBeenCalledTimes(5);
    read.mockImplementation(async () => priced(2222, 60_000));
    connect(false);
    connect(true);
    await advance(119_999);
    expect(read).toHaveBeenCalledTimes(5);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(6);
    expect(view.container.textContent).toContain("2222");
    view.unmount();
  });

  it.each([
    ["an initial error", () => Promise.reject(new Error("down")), "error"],
    ["a live answer", () => Promise.resolve(route()), "14:00"],
  ])(
    "limits reconnects after %s when refreshes fail and nothing is saved",
    async (_, first, shown) => {
      const starts: number[] = [];
      const read = vi.fn(() => {
        starts.push(performance.now());
        return starts.length === 1
          ? first()
          : Promise.reject<Route>(new Error("down"));
      });
      const view = renderWithTheme(<Probe read={read} />);
      await advance(0);
      const opened = performance.now();
      for (let elapsed = 0; elapsed < 400_000; elapsed += 1_000) {
        connect(false);
        connect(true);
        connect(true);
        await advance(0);
        await advance(1_000);
      }
      // The first return reads at once; the next ones wait and share a read.
      expect(starts.slice(1).map((at) => at - opened)).toEqual([
        0, 30_000, 90_000, 210_000, 330_000,
      ]);
      expect(view.container.textContent).toContain(shown);
      // The last return is still owed one read, and then nothing is.
      await advance(3_600_000);
      expect(read).toHaveBeenCalledTimes(7);
      view.unmount();
    },
  );

  it("keeps the retry budget and last read across focus changes", async () => {
    const read = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    await advance(15_000);
    focus.value = false;
    view.rerender(<Probe read={read} />);
    await advance(10_000);
    focus.value = true;
    view.rerender(<Probe read={read} />);
    await advance(19_999);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(3);
    await advance(180_000);
    expect(read).toHaveBeenCalledTimes(5);
    focus.value = false;
    view.rerender(<Probe read={read} />);
    focus.value = true;
    view.rerender(<Probe read={read} />);
    await advance(600_000);
    expect(read).toHaveBeenCalledTimes(5);
    view.unmount();
  });

  it("stops at a live answer without prices", async () => {
    const read = vi
      .fn<() => Promise<Route>>()
      .mockResolvedValueOnce(saved())
      .mockResolvedValue(route());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    await advance(15_000);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(3_600_000);
    expect(read).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it("reads at the deadline after a priced answer, with a new budget", async () => {
    const read = vi
      .fn<() => Promise<Route>>()
      .mockResolvedValueOnce(saved())
      .mockImplementationOnce(async () => priced(1111, 40_000))
      .mockRejectedValue(new Error("down"));
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    await advance(15_000);
    expect(view.container.textContent).toContain("1111");
    await advance(39_999);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(3);
    expect(view.container.textContent).not.toContain("1111");
    await advance(15_000);
    expect(read).toHaveBeenCalledTimes(4);
    await advance(3_600_000);
    expect(read).toHaveBeenCalledTimes(7);
    view.unmount();
  });
});

describe("a page that is hidden, offline or left", () => {
  it.each([
    ["hidden", () => show(false), () => show(true)],
    ["offline", () => connect(false), () => connect(true)],
  ])("asks nothing while %s, and once on the return", async (_, go, back) => {
    const read = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(1_000);
    go();
    await advance(600_000);
    expect(read).toHaveBeenCalledTimes(1);
    back();
    await advance(0);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(14_999);
    expect(read).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it("does not start the budget over when it is hidden and shown", async () => {
    const read = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    for (let i = 0; i < 600; i += 1) {
      show(false);
      await advance(500);
      show(true);
      await advance(500);
    }
    expect(read).toHaveBeenCalledTimes(5);
    view.unmount();
  });

  it("removes expired prices while hidden, and reads when shown", async () => {
    const read = vi
      .fn<() => Promise<Route>>()
      .mockImplementationOnce(async () => priced(1111, 1_000))
      .mockImplementation(async () => priced(2222, 60_000));
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    show(false);
    await advance(1_000);
    expect(view.container.textContent).toContain("14:00");
    expect(view.container.textContent).not.toContain("1111");
    expect(read).toHaveBeenCalledTimes(1);
    show(true);
    await advance(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).toContain("2222");
    view.unmount();
  });

  it("reads once when it is shown after the connection returned", async () => {
    const read = vi.fn(async () => route());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    show(false);
    connect(false);
    connect(true);
    await advance(0);
    expect(read).toHaveBeenCalledTimes(1);
    show(true);
    show(false);
    show(true);
    await advance(0);
    expect(read).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it("asks nothing once closed", async () => {
    const read = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={read} />);
    await advance(0);
    view.unmount();
    show(false);
    show(true);
    connect(true);
    await advance(3_600_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("drops the retries and late prices of a route that was replaced", async () => {
    let late: (data: Route) => void = () => {};
    const old = vi
      .fn<() => Promise<Route>>()
      .mockResolvedValueOnce(saved())
      .mockImplementation(() => new Promise((resolve) => (late = resolve)));
    const next = vi.fn(async () => saved());
    const view = renderWithTheme(<Probe read={old} input="a" />);
    await advance(0);
    await advance(15_000);
    expect(old).toHaveBeenCalledTimes(2);
    view.rerender(<Probe read={next} input="b" />);
    await advance(0);
    late(priced(1111, 60_000));
    await advance(14_999);
    expect(view.container.textContent).not.toContain("1111");
    expect(next).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(next).toHaveBeenCalledTimes(2);
    expect(old).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it("resumes after a hidden expiry on another route without an extra read", async () => {
    const old = vi.fn(async () => priced(1111, 1_000));
    const next = vi.fn(async () => priced(2222, 60_000));
    const view = renderWithTheme(<Probe read={old} input="a" />);
    await advance(0);
    show(false);
    await advance(1_000);
    expect(old).toHaveBeenCalledTimes(1);
    view.rerender(<Probe read={next} input="b" />);
    await advance(0);
    expect(next).toHaveBeenCalledTimes(1);
    show(true);
    await advance(0);
    expect(next).toHaveBeenCalledTimes(1);
    expect(view.container.textContent).toContain("2222");
    view.unmount();
  });

  it("reads at once on the first reconnect after replacing a just-refreshed route", async () => {
    const old = vi.fn(async () => saved());
    const next = vi
      .fn<() => Promise<Route>>()
      .mockResolvedValueOnce(priced(2222, 60_000))
      .mockResolvedValueOnce(priced(3333, 60_000));
    const view = renderWithTheme(<Probe read={old} input="a" />);
    await advance(0);
    await advance(15_000);
    expect(old).toHaveBeenCalledTimes(2);
    view.rerender(<Probe read={next} input="b" />);
    await advance(0);
    expect(next).toHaveBeenCalledTimes(1);
    connect(false);
    connect(true);
    await advance(0);
    expect(next).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).toContain("3333");
    view.unmount();
  });
});
