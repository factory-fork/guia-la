// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DestinationData } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";
import { flagshipRegistry } from "@guia-la/testing/widgets";

import { createT } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { favoritesStorageKey } from "@/lib/favorites";
import type { PlacesWidget } from "@/widget-hosts/places";

// A non-literal specifier keeps the red test compiling before the module
// exists; it still fails when the import is resolved at run time.
const whereStore = (await import("@/lib/where-i-am" as string)) as {
  askWhereYouAre: () => Promise<boolean>;
  resetWhereIAm: () => void;
};

const { renderToString } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToString: (element: ReactNode) => string };

const harness = vi.hoisted(() => ({
  locale: "en",
  params: {} as Record<string, string | string[] | undefined>,
  /** When set, useLocalSearchParams returns this instead of `params` to model async router updates. */
  deliveredParams: undefined as
    Record<string, string | string[] | undefined> | undefined,
  setParamsCalls: [] as Record<string, string | string[] | undefined>[],
  mergeParams: true,
  push: vi.fn(),
}));

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: loadFixture("cotijuba", "destination"),
      categories: loadFixture("cotijuba", "categories"),
      places: loadFixture("cotijuba", "places"),
    } satisfies DestinationData,
  }),
}));

vi.mock("@/generated/registry", async () => ({
  registry: (await import("@guia-la/testing/widgets")).flagshipRegistry,
}));

vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        appEnv: "development",
        appVariant: "cotijuba-web",
        destinationId: "cotijuba",
      },
    },
  },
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
    useLocalSearchParams: () => ({
      locale: harness.locale,
      ...(harness.deliveredParams ?? harness.params),
    }),
    useRouter: () => ({
      push: harness.push,
      setParams: (next: Record<string, string | string[] | undefined>) => {
        harness.setParamsCalls.push(next);
        if (!harness.mergeParams) {
          harness.params = next;
          return;
        }
        const merged: Record<string, string | string[] | undefined> = {
          ...harness.params,
          ...next,
        };
        for (const [key, value] of Object.entries(merged)) {
          if (value === undefined) delete merged[key];
        }
        harness.params = merged;
      },
    }),
    Link: ({ href, children }: { href?: unknown; children?: ReactNode }) =>
      react.isValidElement(children)
        ? react.cloneElement(children as ReactElement<{ href?: unknown }>, {
            href,
          })
        : react.createElement("a", { href }, children),
  };
});

const useKindModule = await import("@/hooks/use-kind");
const { PlacesTop } = await import("@/components/places-top");
const { default: PlacesList } = await import("@/app/[locale]/places/index");
const { default: PlacesHost } = await import("@/widget-hosts/places");

const t = createT("en");
const destination = loadFixture("cotijuba", "destination");
const places = loadFixture("cotijuba", "places");

type MapProps = Parameters<
  Extract<PlacesWidget["PlacesMap"], (...args: never[]) => unknown>
>[0];

async function settle(): Promise<void> {
  for (let tick = 0; tick < 4; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

function placeSlugs(container: HTMLElement): (string | undefined)[] {
  return [...container.querySelectorAll('a[data-testid^="place-"]')].map(
    (link) => link.getAttribute("href")?.split("/").at(-1),
  );
}

function typeInInput(input: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clickButtonByText(container: HTMLElement, text: string): void {
  const button = [
    ...container.querySelectorAll<HTMLElement>('[role="button"]'),
  ].find((el) => el.textContent === text);
  expect(button, `button "${text}" should exist`).toBeDefined();
  act(() => button!.click());
}

/** Answers a location request at once, as a granted browser would. */
function answerWhereYouAre(at: { lat: number; lng: number }): void {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (success: (position: GeolocationPosition) => void) =>
        success({
          coords: { latitude: at.lat, longitude: at.lng },
        } as GeolocationPosition),
    },
  });
}

beforeEach(() => {
  localStorage.clear();
  whereStore.resetWhereIAm();
  delete (navigator as { geolocation?: unknown }).geolocation;
  harness.locale = "en";
  harness.params = {};
  harness.deliveredParams = undefined;
  harness.setParamsCalls = [];
  harness.mergeParams = true;
  harness.push.mockClear();
});

afterEach(() => {
  localStorage.clear();
  whereStore.resetWhereIAm();
  delete (navigator as { geolocation?: unknown }).geolocation;
});

describe("usePlaceQuery and useClearPlaceFilters", () => {
  it("returns empty string on SSR even when ?q= is present, and reads string ?q= on client", () => {
    const usePlaceQuery = (
      useKindModule as unknown as {
        usePlaceQuery: () => [string, (q: string) => void];
      }
    ).usePlaceQuery;

    expect(typeof usePlaceQuery).toBe("function");

    let setter: ((q: string) => void) | undefined;
    function Probe() {
      const [query, setQuery] = usePlaceQuery();
      setter = setQuery;
      return <span data-testid="probe">{query}</span>;
    }

    harness.params = { q: "ponta" };
    const html = renderToString(<Probe />);
    expect(html).toContain('data-testid="probe"></span>');

    const handle = renderWithTheme(<Probe />);
    try {
      expect(byId(handle.container, "probe")?.textContent).toBe("ponta");

      act(() => setter!("praia "));
      expect(harness.setParamsCalls.at(-1)).toEqual({ q: "praia " });

      act(() => setter!("   "));
      expect(harness.setParamsCalls.at(-1)).toEqual({ q: undefined });

      act(() => setter!(""));
      expect(harness.setParamsCalls.at(-1)).toEqual({ q: undefined });
    } finally {
      handle.unmount();
    }
  });

  it("ignores non-string ?q= array values", () => {
    const usePlaceQuery = (
      useKindModule as unknown as {
        usePlaceQuery: () => [string, (q: string) => void];
      }
    ).usePlaceQuery;

    function Probe() {
      const [query] = usePlaceQuery();
      return <span data-testid="probe">{query}</span>;
    }

    harness.params = { q: ["a", "b"] };
    const handle = renderWithTheme(<Probe />);
    try {
      expect(byId(handle.container, "probe")?.textContent).toBe("");
    } finally {
      handle.unmount();
    }
  });

  it("clears kind, saved, and q in a single router.setParams call", () => {
    harness.params = { kind: "beach", saved: "1", q: "ponta" };
    let clear: (() => void) | undefined;
    function Probe() {
      clear = useKindModule.useClearPlaceFilters();
      return null;
    }

    const handle = renderWithTheme(<Probe />);
    try {
      act(() => clear!());
      expect(harness.setParamsCalls).toEqual([
        { kind: undefined, saved: undefined, q: undefined },
      ]);
      expect(harness.params).toEqual({});
    } finally {
      handle.unmount();
    }
  });
});

describe("PlacesTop searchQuery param preservation", () => {
  it("preserves trimmed ?q= alongside ?kind= and ?saved=1 in both tab links", () => {
    const topProps = {
      title: "Places",
      view: "list" as const,
      kind: "beach",
      saved: true,
      searchQuery: "  ponta norte  ",
    };
    const handle = renderWithTheme(
      <LocaleProvider locale="en">
        <PlacesTop {...topProps} />
      </LocaleProvider>,
    );
    try {
      expect(byId(handle.container, "list-link")?.getAttribute("href")).toBe(
        "/en/places?kind=beach&saved=1&q=ponta+norte",
      );
      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        "/en/widgets/places?kind=beach&saved=1&q=ponta+norte",
      );
    } finally {
      handle.unmount();
    }
  });

  it("omits ?q= when searchQuery is empty or whitespace-only", () => {
    const topProps = {
      title: "Places",
      view: "map" as const,
      kind: null,
      saved: false,
      searchQuery: "   ",
    };
    const handle = renderWithTheme(
      <LocaleProvider locale="en">
        <PlacesTop {...topProps} />
      </LocaleProvider>,
    );
    try {
      expect(byId(handle.container, "list-link")?.getAttribute("href")).toBe(
        "/en/places",
      );
      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        "/en/widgets/places",
      );
    } finally {
      handle.unmount();
    }
  });
});

describe("PlacesList shared URL search", () => {
  it("initializes input and filters places accent-insensitively from ?q= and preserves it on map-link", async () => {
    harness.params = { q: "tres" };
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const input = byId(handle.container, "places-search") as HTMLInputElement;
      expect(input.value).toBe("tres");
      expect(placeSlugs(handle.container)).toEqual(["barraca-tres-coqueiros"]);
      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        "/en/widgets/places?q=tres",
      );
    } finally {
      handle.unmount();
    }
  });

  it("updates ?q= as the user types, syncs external changes, avoids stale echoes, and clears all filters", async () => {
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      const input = byId(handle.container, "places-search") as HTMLInputElement;

      // Simulate an async router where setParams lags behind keystrokes.
      harness.deliveredParams = {};
      typeInInput(input, "p");
      typeInInput(input, "ponta");
      expect(input.value).toBe("ponta");
      expect(harness.params).toEqual({ q: "ponta" });
      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        "/en/widgets/places?q=ponta",
      );

      // Simulate a stale echo of the earlier keystroke "p" arriving after "ponta".
      harness.deliveredParams = { q: "p" };
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("ponta");

      // Router catches up to "ponta".
      harness.deliveredParams = undefined;
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("ponta");

      // Simulate external navigation (e.g. Back/Forward) to a different query.
      harness.params = { q: "museum" };
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("museum");
      expect(placeSlugs(handle.container)).toEqual([]);
      expect(handle.container.textContent).toContain(t("places.noMatch"));

      clickButtonByText(handle.container, t("places.clear"));
      handle.rerender(<PlacesList />);
      await settle();

      expect(input.value).toBe("");
      expect(harness.params).toEqual({});
      expect(placeSlugs(handle.container)).toHaveLength(places.length);
    } finally {
      handle.unmount();
    }
  });

  it("keeps today's order until it knows where you are", async () => {
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      expect(placeSlugs(handle.container)).toEqual(
        places.map(({ slug }) => slug),
      );
      expect(handle.container.textContent).not.toContain(
        t("places.nearestFirst"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("puts the nearest first in a list that is already open", async () => {
    const last = places.at(-1)!;
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      expect(placeSlugs(handle.container)[0]).not.toBe(last.slug);
      // A screen reader announces a change in a line that was already there.
      const line = [
        ...handle.container.querySelectorAll('[aria-live="polite"]'),
      ].find((node) =>
        node.textContent?.includes(t("places.count", { count: places.length })),
      )!;
      await act(async () => {
        answerWhereYouAre(last.location);
        await whereStore.askWhereYouAre();
      });
      expect(line.isConnected).toBe(true);
      expect(line.textContent).toContain(t("places.nearestFirst"));
      expect(placeSlugs(handle.container)[0]).toBe(last.slug);
      expect(handle.container.textContent).toContain(t("places.nearestFirst"));
    } finally {
      handle.unmount();
    }
  });

  it("puts the nearest first once it knows where you are, and says so", async () => {
    const last = places.at(-1)!;
    act(() => {
      answerWhereYouAre(last.location);
      void whereStore.askWhereYouAre();
    });
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      expect(placeSlugs(handle.container)[0]).toBe(last.slug);
      expect(handle.container.textContent).toContain(t("places.nearestFirst"));
    } finally {
      handle.unmount();
    }
  });
});

describe("PlacesHost shared URL search and filtering", () => {
  it("delegates filtering to widget.filterPlaces, renders accessible search input, and filters both pins and StillMap", async () => {
    const filterSpy = vi.fn(flagshipRegistry.places.filterPlaces);
    let received: MapProps | undefined;
    const widget = {
      filterPlaces: filterSpy,
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
    };

    const idOf = (slug: string) => places.find((p) => p.slug === slug)!.id;
    localStorage.setItem(
      favoritesStorageKey(destination.id),
      JSON.stringify([
        idOf("praia-da-ponta-norte"),
        idOf("barraca-tres-coqueiros"),
        idOf("sabor-da-mata"),
      ]),
    );
    harness.params = {
      kind: "restaurant",
      saved: "1",
      q: "tres",
      place: "sabor-da-mata",
    };

    const handle = renderWithTheme(
      <PlacesHost
        locale="en"
        t={createT("en")}
        widget={widget as unknown as PlacesWidget}
      />,
    );
    try {
      await settle();

      expect(filterSpy).toHaveBeenCalled();
      expect(received?.places.map((p) => p.slug)).toEqual([
        "barraca-tres-coqueiros",
      ]);
      // Focus is dropped when the requested place is filtered out by search.
      expect(received?.focus).toBeUndefined();

      const still = renderWithTheme(
        <LocaleProvider locale="en">{received?.drawing}</LocaleProvider>,
      );
      try {
        const dots = [
          ...still.container.querySelectorAll('[data-testid^="dot-"]'),
        ].map((dot) => dot.getAttribute("data-testid"));
        expect(dots).toEqual(["dot-barraca-tres-coqueiros"]);
      } finally {
        still.unmount();
      }

      const header = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        const input = byId(
          header.container,
          "places-search",
        ) as HTMLInputElement;
        expect(input).not.toBeNull();
        expect(input.getAttribute("aria-label")).toBe(t("places.search"));
        expect(input.getAttribute("placeholder")).toBe(t("places.searchHint"));
        expect(input.value).toBe("tres");
        expect(byId(header.container, "list-link")?.getAttribute("href")).toBe(
          "/en/places?kind=restaurant&saved=1&q=tres",
        );
      } finally {
        header.unmount();
      }
    } finally {
      handle.unmount();
    }
  });

  it("updates URL ?q= when typing in the map search input and filters pins live", async () => {
    let received: MapProps | undefined;
    const widget = {
      filterPlaces: flagshipRegistry.places.filterPlaces,
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
    };

    const handle = renderWithTheme(
      <PlacesHost
        locale="en"
        t={createT("en")}
        widget={widget as unknown as PlacesWidget}
      />,
    );
    try {
      await settle();

      const header = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        const input = byId(
          header.container,
          "places-search",
        ) as HTMLInputElement;
        typeInInput(input, "northern tip");
        await settle();
      } finally {
        header.unmount();
      }

      expect(harness.params).toEqual({ q: "northern tip" });
      expect(received?.places.map((p) => p.slug)).toEqual([
        "praia-da-ponta-norte",
      ]);

      const updatedHeader = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        expect(
          byId(updatedHeader.container, "list-link")?.getAttribute("href"),
        ).toBe("/en/places?q=northern+tip");
      } finally {
        updatedHeader.unmount();
      }
    } finally {
      handle.unmount();
    }
  });

  it("shows empty state and Clear button on map for zero search matches even without savedOnly, and clears kind/saved/q", async () => {
    let received: MapProps | undefined;
    const widget = {
      filterPlaces: flagshipRegistry.places.filterPlaces,
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
    };

    harness.params = { kind: "beach", q: "museum" };
    const handle = renderWithTheme(
      <PlacesHost
        locale="en"
        t={createT("en")}
        widget={widget as unknown as PlacesWidget}
      />,
    );
    try {
      await settle();

      expect(received?.places).toEqual([]);
      const header = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        expect(header.container.textContent).toContain(t("places.noMatch"));
        clickButtonByText(header.container, t("places.clear"));
      } finally {
        header.unmount();
      }

      expect(harness.setParamsCalls.at(-1)).toEqual({
        kind: undefined,
        saved: undefined,
        q: undefined,
      });
      expect(harness.params).toEqual({});

      handle.rerender(
        <PlacesHost
          locale="en"
          t={createT("en")}
          widget={widget as unknown as PlacesWidget}
        />,
      );
      await settle();
      expect(received?.places).toHaveLength(places.length);
    } finally {
      handle.unmount();
    }
  });
});
