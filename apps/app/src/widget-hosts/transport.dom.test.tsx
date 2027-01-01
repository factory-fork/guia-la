// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale } from "@guia-la/core";
import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
} from "@guia-la/contracts";
import { ThemeProvider } from "@guia-la/ui";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { API_READ_DEADLINE_MS } from "@/hooks/use-api-read";
import { createT } from "@/i18n";

import TransportHost from "./transport";

// The app declares no type package for react-dom, so the server renderer is
// loaded untyped, the way use-api-read.dom.test.tsx loads it.
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

// Force reduced motion so the loading skeletons never pulse: the animation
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

/**
 * The transport host (spec mvp-cotijuba 5, 6). Failure class served: a host
 * that hides one section when the other read fails, shows a dead retry, drops
 * the way back, shows data of a locale or route left behind, or makes a
 * request during a static export.
 *
 * The API seam (@/data/api) is mocked, never the hook or the state views
 * under it: each test decides what a read answers. The widget itself cannot
 * be imported here (only generated files may import a widget package), so
 * stand-ins print what the host handed them.
 */

const api = vi.hoisted(() => ({
  hasApi: true,
  next: vi.fn<(limit: number) => Promise<unknown>>(),
  schedules: vi.fn<() => Promise<unknown>>(),
  route: vi.fn<(routeId: string) => Promise<unknown>>(),
  time: vi.fn<() => Promise<number>>(),
}));

vi.mock("@/data/api", () => ({
  hasApi: () => api.hasApi,
  readNextBoats: api.next,
  readBoatSchedules: api.schedules,
  readBoatRoute: api.route,
  readServerTime: api.time,
}));

// The way back to the list is a real Link: keep its anchor without loading
// expo-router's navigator.
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    useIsFocused: () => true,
    Link: ({
      href,
      children,
    }: {
      href: string;
      asChild?: boolean;
      children: ReactElement<object>;
    }) => react.cloneElement(children, { href } as object),
  };
});

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: { destination: loadFixture("cotijuba", "destination") },
  }),
}));
// The page's drawing is a plain picture here; phones alone need expo-image.
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const ROUTE_ID = "r-0123456789abcdef";
const OTHER_ID = "r-fedcba9876543210";
const t = createT("en");

// Synthetic answers in the contracts' shapes; every name is made up.
const PROVENANCE = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const LEG = {
  // A pier of the destination, named in full: its boats open first.
  route_from: "Synthetic Cotijuba pier",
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
  routes: [
    {
      route_id: OTHER_ID,
      route_from: LEG.route_to,
      route_to: LEG.route_from,
      schedules: [SCHEDULE],
    },
    { route_id: ROUTE_ID, ...LEG, schedules: [SCHEDULE] },
  ],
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

/** What each stand-in was handed, in render order. */
const seen = {
  next: [] as { t: unknown; locale: string; now?: number | null }[],
  schedules: [] as { t: unknown; locale: string; now?: number | null }[],
  route: [] as { t: unknown; locale: string; now?: number | null }[],
};

type StandInProps = {
  data: unknown;
  t: (key: string) => string;
  locale: string;
  now?: number | null;
  selected?: string | null;
  onSelect?: (routeId: string) => void;
  panel?: string;
};

/** A stand-in for the transport widget: it prints the answer it was given. */
const widget = {
  NextDepartureCard: ({ data, t, locale, now }: StandInProps) => {
    seen.next.push({ t, locale, now });
    return <output data-widget="next">{JSON.stringify(data)}</output>;
  },
  RoutePicker: ({
    data,
    t,
    locale,
    selected,
    onSelect,
    panel,
  }: StandInProps) => {
    seen.schedules.push({ t, locale });
    return (
      <output
        data-widget="schedules"
        data-selected={selected}
        data-panel={panel}
      >
        {JSON.stringify(data)}
        <button onClick={() => onSelect?.(OTHER_ID)} />
      </output>
    );
  },
  RouteDetail: ({ data, t, locale, now }: StandInProps) => {
    seen.route.push({ t, locale, now });
    return <output data-widget="route">{JSON.stringify(data)}</output>;
  },
};

const OPEN_ROUTE = '[data-widget="schedules"] button';
const RETRY = '[role="alert"] [role="button"]';

function all(container: HTMLElement, selector: string): Element[] {
  return [...container.querySelectorAll(selector)];
}

function render(locale: Locale = "en", translator = createT(locale)) {
  return renderWithTheme(
    <TransportHost locale={locale} t={translator} widget={widget} />,
  );
}

/** A read the test settles by hand. */
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Flush a read's promise continuation and the render it causes. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 3; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function press(container: HTMLElement, selector: string): void {
  const target = container.querySelector<HTMLElement>(selector);
  expect(target, `expected ${selector} on screen`).not.toBeNull();
  act(() => {
    target?.click();
  });
}

/** Queue both list reads: `failing` rejects, the other answers its data. */
function failOne(failing: "next" | "schedules"): void {
  api.next.mockReset();
  api.schedules.mockReset();
  for (const name of ["next", "schedules"] as const) {
    if (name === failing)
      api[name].mockRejectedValue(new Error("network error"));
    else api[name].mockResolvedValue(name === "next" ? NEXT : SCHEDULES);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
  api.hasApi = true;
  api.next.mockReset();
  api.schedules.mockReset();
  api.route.mockReset().mockResolvedValue(ROUTE);
  api.time.mockReset().mockImplementation(async () => Date.now());
  for (const handed of [seen.next, seen.schedules, seen.route])
    handed.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("transport host", () => {
  it("holds the loading state and makes no read during a static render", () => {
    // A static export renders without effects: the raw HTML of the route is
    // the loading state, and no request goes out (spec mvp-cotijuba 6).
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);

    const html = renderToStaticMarkup(
      <ThemeProvider initialModeSetting="light">
        <TransportHost locale="en" t={t} widget={widget} />
      </ThemeProvider>,
    );

    expect(api.next).not.toHaveBeenCalled();
    expect(api.schedules).not.toHaveBeenCalled();
    expect(api.route).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="transport-host"');
    expect(html.match(/role="progressbar"/g)).toHaveLength(2);
    expect(html).not.toContain("data-widget");
  });

  it("shows one loading state per read and no widget until an answer arrives", async () => {
    api.next.mockReturnValue(new Promise(() => {}));
    api.schedules.mockReturnValue(new Promise(() => {}));
    const handle = render();
    try {
      await settle();

      // The element the native flow waits for is the host's root.
      expect(
        handle.container.firstElementChild?.getAttribute("data-testid"),
      ).toBe("transport-host");
      expect(api.next).toHaveBeenCalledTimes(1);
      expect(api.schedules).toHaveBeenCalledTimes(1);
      expect(api.route).not.toHaveBeenCalled();

      const bars = all(handle.container, '[role="progressbar"]');
      expect(bars).toHaveLength(2);
      for (const bar of bars) {
        expect(bar.getAttribute("aria-label")).toBe(
          t("widgets.transport.loading"),
        );
      }
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("hands each read's answer to the widget with the route's t and locale", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const translator = createT("en");
    const handle = render("en", translator);
    try {
      await settle();

      expect(
        handle.container.querySelector('[data-widget="next"]')?.textContent,
      ).toBe(JSON.stringify(NEXT));
      expect(
        handle.container.querySelector('[data-widget="schedules"]')
          ?.textContent,
      ).toBe(JSON.stringify(SCHEDULES));
      expect(seen.next[0]).toMatchObject({ t: translator, locale: "en" });
      expect(seen.schedules[0]).toEqual({ t: translator, locale: "en" });

      // One h1, the page title, over the widget's own level-2 headings.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.transport.title"),
      );
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(api.next).toHaveBeenCalledWith(20);
    } finally {
      handle.unmount();
    }
  });

  it.each(["next", "schedules"] as const)(
    "keeps the other section on screen when the %s read fails",
    async (failing) => {
      failOne(failing);
      const shown = failing === "next" ? "schedules" : "next";
      const handle = render();
      try {
        await settle();

        const [alert] = all(handle.container, '[role="alert"]');
        expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
        expect(alert?.textContent).toContain(t("places.errorTitle"));
        expect(alert?.textContent).toContain(t("widgets.transport.error"));
        expect(alert?.textContent).not.toContain(t("places.timeout"));
        // The read's own message is for the logs (D-14): the screen shows
        // catalog strings only.
        expect(handle.container.textContent).not.toContain("network error");
        expect(all(handle.container, RETRY)).toHaveLength(1);

        expect(
          handle.container.querySelector(`[data-widget="${shown}"]`),
        ).not.toBeNull();
        // The timetables bring the open route's own part with them.
        expect(all(handle.container, "[data-widget]")).toHaveLength(
          failing === "next" ? 2 : 1,
        );
        expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
        // The error title sits under the page's h1.
        expect(all(handle.container, "h1")).toHaveLength(1);
        expect(alert?.querySelector("h2")).not.toBeNull();
      } finally {
        handle.unmount();
      }
    },
  );

  it("turns a read still pending at 5 s into the timeout error, with retry", async () => {
    api.next.mockReturnValue(new Promise(() => {}));
    api.schedules.mockResolvedValue(SCHEDULES);
    const handle = render();
    try {
      await settle();
      await advance(API_READ_DEADLINE_MS - 1);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);

      await advance(1);
      const [alert] = all(handle.container, '[role="alert"]');
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(alert?.textContent).toContain(t("places.timeout"));
      expect(alert?.textContent).not.toContain(t("widgets.transport.error"));
      expect(all(handle.container, RETRY)).toHaveLength(1);
      expect(
        handle.container.querySelector('[data-widget="schedules"]'),
      ).not.toBeNull();
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("retries only the read that failed", async () => {
    const second = deferred();
    api.next
      .mockRejectedValueOnce(new Error("network error"))
      .mockReturnValueOnce(second.promise);
    api.schedules.mockResolvedValue(SCHEDULES);
    const handle = render();
    try {
      await settle();
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(api.next).toHaveBeenCalledTimes(1);

      press(handle.container, RETRY);

      // Loading at once, and the other section is neither redrawn nor read again.
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(1);
      expect(
        handle.container.querySelector('[data-widget="schedules"]'),
      ).not.toBeNull();
      expect(api.schedules).toHaveBeenCalledTimes(1);

      // The failed read runs again; the other does not.
      await settle();
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(1);
      expect(seen.next).toHaveLength(0);
      act(() => {
        second.resolve(NEXT);
      });
      await settle();
      expect(
        handle.container.querySelector('[data-widget="next"]')?.textContent,
      ).toBe(JSON.stringify(NEXT));
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("says once that nothing loaded, and tries both reads again together", async () => {
    api.next.mockRejectedValueOnce(new Error("network error"));
    api.schedules.mockRejectedValueOnce(new Error("network error"));
    const handle = render();
    try {
      await settle();
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(all(handle.container, RETRY)).toHaveLength(1);

      api.next.mockResolvedValue(NEXT);
      api.schedules.mockResolvedValue(SCHEDULES);
      press(handle.container, RETRY);
      await settle();
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(2);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(all(handle.container, "[data-widget]")).toHaveLength(3);
    } finally {
      handle.unmount();
    }
  });

  it("ties the open route to the switch that shows it", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const handle = render();
    try {
      await settle();
      const panel = handle.container.querySelector('[role="tabpanel"]');
      expect(panel?.querySelector('[data-widget="route"]')).not.toBeNull();
      expect(panel?.id).toBe(
        handle.container
          .querySelector('[data-widget="schedules"]')
          ?.getAttribute("data-panel"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("shows the error state, without retry, when the build has no API", async () => {
    // Unset APP_API_URL on native: there is nothing to read and nothing that
    // trying again could change (spec mvp-cotijuba 3).
    api.hasApi = false;
    const handle = render();
    try {
      // From the first render: there is nothing to wait for.
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      await settle();

      expect(api.next).not.toHaveBeenCalled();
      expect(api.schedules).not.toHaveBeenCalled();
      expect(api.route).not.toHaveBeenCalled();
      for (const alert of all(handle.container, '[role="alert"]')) {
        expect(alert.textContent).toContain(t("widgets.transport.error"));
      }
      expect(all(handle.container, '[role="button"]')).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("opens on the destination's own departures, and another route when picked", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const other = deferred();
    api.route.mockResolvedValueOnce(ROUTE).mockReturnValueOnce(other.promise);
    const translator = createT("en");
    const handle = render("en", translator);
    const selected = () =>
      handle.container
        .querySelector('[data-widget="schedules"]')
        ?.getAttribute("data-selected");
    try {
      await settle();
      // The list names the other pier first; the island's own route opens.
      expect(api.route.mock.calls).toEqual([[ROUTE_ID]]);
      expect(selected()).toBe(ROUTE_ID);
      expect(
        handle.container.querySelector('[data-widget="route"]')?.textContent,
      ).toBe(JSON.stringify(ROUTE));
      expect(seen.route[0]).toMatchObject({ t: translator, locale: "en" });

      press(handle.container, OPEN_ROUTE);
      await settle();
      expect(api.route.mock.calls).toEqual([[ROUTE_ID], [OTHER_ID]]);
      expect(selected()).toBe(OTHER_ID);
      // The first route's boats never stand under the second one's name.
      expect(
        handle.container.querySelector('[data-widget="route"]'),
      ).toBeNull();
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(1);
      // The rest of the page stays as it is.
      expect(api.next).toHaveBeenCalledTimes(1);
      expect(api.schedules).toHaveBeenCalledTimes(1);

      const answer = {
        ...ROUTE,
        route: { route_id: OTHER_ID, route_from: "B", route_to: "A" },
      };
      act(() => {
        other.resolve(answer);
      });
      await settle();
      expect(
        handle.container.querySelector('[data-widget="route"]')?.textContent,
      ).toBe(JSON.stringify(answer));
    } finally {
      handle.unmount();
    }
  });

  it("shows a failed route read with its own retry, under the switch", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    api.route
      .mockReset()
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce(ROUTE);
    const handle = render();
    try {
      await settle();
      const [alert] = all(handle.container, '[role="alert"]');
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(alert?.textContent).toContain(t("widgets.transport.error"));
      expect(all(handle.container, "[data-widget]")).toHaveLength(2);

      press(handle.container, RETRY);
      await settle();
      expect(api.route).toHaveBeenCalledTimes(2);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(
        handle.container.querySelector('[data-widget="route"]'),
      ).not.toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("opens no route where there are none, or no timetable", async () => {
    api.next.mockResolvedValue(NEXT);
    for (const answer of [
      { ...SCHEDULES, routes: [] },
      { ...SCHEDULES, data_available: false },
    ]) {
      api.schedules.mockResolvedValue(answer);
      const handle = render();
      try {
        await settle();
        expect(all(handle.container, "[data-widget]")).toHaveLength(2);
        expect(api.route).not.toHaveBeenCalled();
      } finally {
        handle.unmount();
      }
    }
  });

  it("keeps route times but removes both prices if the refresh fails", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    api.route
      .mockResolvedValueOnce({
        ...ROUTE,
        fareDeadline: performance.now() + 1000,
        schedules: [{ ...SCHEDULE, fares: { rates: { weekday: 1234 } } }],
        days: [{ departures: [{ local_time: "14:00", fareCentavos: 1234 }] }],
      })
      .mockRejectedValue(new Error("offline"));
    const handle = render();
    const detail = () =>
      handle.container.querySelector('[data-widget="route"]')?.textContent;
    try {
      await settle();
      expect(detail()).toContain("fareCentavos");
      await advance(1000);
      await settle();
      expect(api.route).toHaveBeenCalledTimes(2);
      expect(detail()).toContain("14:00");
      expect(detail()).not.toContain("fareCentavos");
      expect(detail()).not.toContain("fares");
    } finally {
      handle.unmount();
    }
  });

  it("hands the widget the API's time, never the phone's", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const server = Date.now();
    api.time.mockResolvedValue(server);
    vi.setSystemTime(server + 26 * 3_600_000);
    const handle = render();
    try {
      await settle();
      await advance(60_000);
      expect(seen.next.at(-1)?.now).toBe(server + 60_000);
      expect(seen.route.at(-1)?.now).toBe(server + 60_000);
      // The phone's own day is another one, and starts no read.
      expect(api.next).toHaveBeenCalledTimes(1);
    } finally {
      handle.unmount();
    }
  });

  it("hands over no time at all while the API's is unknown", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    api.time.mockRejectedValue(new Error("down"));
    const handle = render();
    try {
      await settle();
      expect(seen.next.at(-1)?.now).toBeNull();
      expect(seen.route.at(-1)?.now).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("reads everything again when the destination's day changes", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    vi.setSystemTime(new Date("2026-12-24T02:59:00Z")); // 23:59 there
    const handle = render();
    try {
      await settle();
      for (const read of [api.next, api.schedules, api.route]) {
        expect(read).toHaveBeenCalledTimes(1);
      }
      await advance(60_000);
      await settle();
      for (const read of [api.next, api.schedules, api.route]) {
        expect(read).toHaveBeenCalledTimes(2);
      }
    } finally {
      handle.unmount();
    }
  });

  it("reads again for a new locale and shows nothing of the previous one", async () => {
    api.schedules.mockResolvedValue(SCHEDULES);
    const second = deferred();
    api.next.mockResolvedValueOnce(NEXT).mockReturnValueOnce(second.promise);
    const handle = render("en");
    try {
      await settle();
      expect(all(handle.container, "[data-widget]")).toHaveLength(3);

      handle.rerender(
        <TransportHost locale="pt-BR" t={createT("pt-BR")} widget={widget} />,
      );
      // Loading at once under the new locale: no English answer stays.
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(2);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        createT("pt-BR")("widgets.transport.title"),
      );

      await settle();
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(2);
      // The schedule list answered in the new locale; the next boats have not
      // answered yet, and nothing of English is on screen.
      expect(all(handle.container, "[data-widget]")).toHaveLength(2);
      expect(seen.schedules.at(-1)?.locale).toBe("pt-BR");
      expect(seen.next.every((handed) => handed.locale === "en")).toBe(true);

      act(() => {
        second.resolve(NEXT);
      });
      await settle();
      expect(seen.next.at(-1)?.locale).toBe("pt-BR");
      expect(all(handle.container, "[data-widget]")).toHaveLength(3);
    } finally {
      handle.unmount();
    }
  });
});
