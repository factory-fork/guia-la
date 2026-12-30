// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DestinationData } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";
import { flagshipRegistry } from "@guia-la/testing/widgets";

import { createT } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import type { PlacesWidget } from "@/widget-hosts/places";

const harness = vi.hoisted(() => ({
  locale: "en",
  params: {} as Record<string, string | string[] | undefined>,
  deliveredParams: undefined as
    Record<string, string | string[] | undefined> | undefined,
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

const { useSyncedPlaceQuery } = await import("@/hooks/use-kind");
const { default: PlacesList } = await import("@/app/[locale]/places/index");
const { default: PlacesHost } = await import("@/widget-hosts/places");

const t = createT("en");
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

beforeEach(() => {
  localStorage.clear();
  harness.locale = "en";
  harness.params = {};
  harness.deliveredParams = undefined;
  harness.push.mockClear();
});

afterEach(() => {
  localStorage.clear();
});

describe("useSyncedPlaceQuery edge cases", () => {
  it("retires duplicate pending entries when router coalesces a -> ab -> a to final a", async () => {
    let onChange: ((q: string) => void) | undefined;
    function Probe() {
      const [query, setQuery] = useSyncedPlaceQuery();
      onChange = setQuery;
      return <span data-testid="probe">{query}</span>;
    }

    harness.deliveredParams = {};
    const handle = renderWithTheme(<Probe />);
    try {
      await settle();

      act(() => onChange!("a"));
      act(() => onChange!("ab"));
      act(() => onChange!("a"));
      expect(byId(handle.container, "probe")?.textContent).toBe("a");

      // Router coalesces all three edits and delivers only the final "a".
      harness.deliveredParams = { q: "a" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("a");

      // External navigation to ?q=ab must NOT be mistaken for a stale echo.
      harness.deliveredParams = { q: "ab" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("ab");
    } finally {
      handle.unmount();
    }
  });

  it("ignores delayed ab when user returns to committed URL value a while ab is in flight", async () => {
    let onChange: ((q: string) => void) | undefined;
    function Probe() {
      const [query, setQuery] = useSyncedPlaceQuery();
      onChange = setQuery;
      return <span data-testid="probe">{query}</span>;
    }

    harness.params = { q: "a" };
    harness.deliveredParams = { q: "a" };
    const handle = renderWithTheme(<Probe />);
    try {
      await settle();

      act(() => onChange!("ab"));
      act(() => onChange!("a"));
      expect(byId(handle.container, "probe")?.textContent).toBe("a");

      // Delayed intermediate echo "ab" arrives first; user wants "a" kept.
      harness.deliveredParams = { q: "ab" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("a");

      // Final "a" arrives and clears pending state.
      harness.deliveredParams = { q: "a" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("a");

      // Subsequent external navigation to ?q=ab applies cleanly.
      harness.deliveredParams = { q: "ab" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("ab");
    } finally {
      handle.unmount();
    }
  });

  it("keeps the newest text when an edit back to the committed value is still in flight", async () => {
    let onChange: ((q: string) => void) | undefined;
    function Probe() {
      const [query, setQuery] = useSyncedPlaceQuery();
      onChange = setQuery;
      return <span data-testid="probe">{query}</span>;
    }

    harness.params = { q: "a" };
    harness.deliveredParams = { q: "a" };
    const handle = renderWithTheme(<Probe />);
    try {
      await settle();
      act(() => onChange!("ab"));
      act(() => onChange!("a"));
      act(() => onChange!("ac"));

      // The router catches up one edit at a time.
      for (const q of ["ab", "a", "ac"]) {
        harness.deliveredParams = { q };
        handle.rerender(<Probe />);
        await settle();
        expect(byId(handle.container, "probe")?.textContent).toBe("ac");
      }
    } finally {
      handle.unmount();
    }
  });

  it("ignores lagging in-order echo p before ponta and adopts external p after catch-up", async () => {
    let onChange: ((q: string) => void) | undefined;
    function Probe() {
      const [query, setQuery] = useSyncedPlaceQuery();
      onChange = setQuery;
      return <span data-testid="probe">{query}</span>;
    }

    harness.deliveredParams = {};
    const handle = renderWithTheme(<Probe />);
    try {
      await settle();

      act(() => onChange!("p"));
      act(() => onChange!("ponta"));

      // Delayed earlier echo "p" arrives while "ponta" is newer.
      harness.deliveredParams = { q: "p" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("ponta");

      // Router catches up to "ponta".
      harness.deliveredParams = { q: "ponta" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("ponta");

      // Later external navigation back to ?q=p applies cleanly.
      harness.deliveredParams = { q: "p" };
      handle.rerender(<Probe />);
      await settle();
      expect(byId(handle.container, "probe")?.textContent).toBe("p");
    } finally {
      handle.unmount();
    }
  });

  it("keeps PlacesList cleared when a pre-clear echo arrives after pressing Clear", async () => {
    harness.deliveredParams = {};
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      const input = byId(handle.container, "places-search") as HTMLInputElement;

      typeInInput(input, "museum");
      expect(placeSlugs(handle.container)).toEqual([]);

      clickButtonByText(handle.container, t("places.clear"));
      expect(input.value).toBe("");
      expect(placeSlugs(handle.container)).toHaveLength(places.length);

      // Delayed pre-clear echo arrives before the clear update settles.
      harness.deliveredParams = { q: "museum" };
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("");
      expect(placeSlugs(handle.container)).toHaveLength(places.length);

      // Clear update settles in the URL.
      harness.deliveredParams = {};
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("");

      // Genuine later external navigation to ?q=museum applies again.
      harness.deliveredParams = { q: "museum" };
      handle.rerender(<PlacesList />);
      await settle();
      expect(input.value).toBe("museum");
      expect(placeSlugs(handle.container)).toEqual([]);
    } finally {
      handle.unmount();
    }
  });

  it("keeps PlacesHost cleared when a pre-clear echo arrives after pressing Clear", async () => {
    let received: MapProps | undefined;
    const widget: PlacesWidget = {
      filterPlaces: flagshipRegistry.places.filterPlaces,
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
    };

    harness.deliveredParams = {};
    const handle = renderWithTheme(
      <PlacesHost locale="en" t={createT("en")} widget={widget} />,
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
        typeInInput(input, "museum");
        await settle();
      } finally {
        header.unmount();
      }
      expect(received?.places).toEqual([]);

      const emptyHeader = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        clickButtonByText(emptyHeader.container, t("places.clear"));
        await settle();
      } finally {
        emptyHeader.unmount();
      }
      expect(received?.places).toHaveLength(places.length);

      // Delayed pre-clear echo arrives before the clear update settles.
      harness.deliveredParams = { q: "museum" };
      handle.rerender(
        <PlacesHost locale="en" t={createT("en")} widget={widget} />,
      );
      await settle();
      expect(received?.places).toHaveLength(places.length);

      const clearedHeader = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        expect(
          (byId(clearedHeader.container, "places-search") as HTMLInputElement)
            .value,
        ).toBe("");
      } finally {
        clearedHeader.unmount();
      }

      // Clear update settles in the URL.
      harness.deliveredParams = {};
      handle.rerender(
        <PlacesHost locale="en" t={createT("en")} widget={widget} />,
      );
      await settle();

      // Genuine later external navigation to ?q=museum applies again.
      harness.deliveredParams = { q: "museum" };
      handle.rerender(
        <PlacesHost locale="en" t={createT("en")} widget={widget} />,
      );
      await settle();
      expect(received?.places).toEqual([]);
    } finally {
      handle.unmount();
    }
  });
});
