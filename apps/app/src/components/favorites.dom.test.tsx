// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveContent, type DestinationData } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";
import { flagshipRegistry } from "@guia-la/testing/widgets";

import { createT, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { favoritesStorageKey } from "@/lib/favorites";
import type { PlacesWidget } from "@/widget-hosts/places";

const harness = vi.hoisted(() => ({
  locale: "en" as string,
  slug: "praia-da-ponta-norte",
  params: {} as Record<string, string | undefined>,
  openInMapsApp: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: {
        ...loadFixture("cotijuba", "destination"),
        contact: { name: "Associação de exemplo", email: "guia@example.org" },
      },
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
      slug: harness.slug,
      ...harness.params,
    }),
    useRouter: () => ({
      push: harness.push,
      setParams: (next: Record<string, string | undefined>) => {
        const merged: Record<string, string | undefined> = {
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

const { default: PlacesList } = await import("@/app/[locale]/places/index");
const { default: PlaceDetail } = await import("@/app/[locale]/places/[slug]");
const { default: Privacy } = await import("@/app/[locale]/privacy");
const { PlaceCard } = await import("@/components/place-card");
const { toggleAccessibilityState } = await import("@/components/places-top");
const { default: PlacesHost } = await import("@/widget-hosts/places");

const t = createT("en");
const destination = loadFixture("cotijuba", "destination");
const categories = loadFixture("cotijuba", "categories");
const places = loadFixture("cotijuba", "places");
const firstPlace = places[0]!;
const secondPlace = places[1]!;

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

beforeEach(() => {
  localStorage.clear();
  harness.locale = "en";
  harness.slug = firstPlace.slug;
  harness.params = {};
  harness.push.mockClear();
  harness.openInMapsApp.mockClear();
});

afterEach(() => {
  localStorage.clear();
});

describe("PlaceCard favorite button", () => {
  it("renders the favorite button as a sibling of the link with aria-pressed and accessible name", async () => {
    const onToggle = vi.fn();
    const content = resolveContent(firstPlace, "en", destination.defaultLocale);
    const handle = renderWithTheme(
      <LocaleProvider locale="en">
        <PlaceCard
          place={firstPlace}
          defaultLocale={destination.defaultLocale}
          kind={
            categories.find(({ id }) => id === firstPlace.category)?.label.en
          }
          large={false}
          saved={false}
          onToggleFavorite={onToggle}
        />
      </LocaleProvider>,
    );
    try {
      const link = byId(handle.container, `place-${firstPlace.slug}`);
      const fav = byId(handle.container, `favorite-${firstPlace.slug}`);

      expect(link).not.toBeNull();
      expect(fav).not.toBeNull();
      // Critical a11y invariant: interactive button must NEVER be nested inside the link.
      expect(link!.contains(fav)).toBe(false);
      expect(fav!.getAttribute("role")).toBe("button");
      expect(fav!.getAttribute("aria-pressed")).toBe("false");
      expect(fav!.getAttribute("aria-selected")).toBeNull();
      expect(fav!.getAttribute("aria-label")).toContain(content.name);

      act(() => fav!.click());
      expect(onToggle).toHaveBeenCalledTimes(1);
    } finally {
      handle.unmount();
    }
  });
});

describe("PlacesList favorites workflow", () => {
  it("toggles favorites, persists to localStorage, filters with ?saved=1, and shares filter with map", async () => {
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const favFirst = byId(handle.container, `favorite-${firstPlace.slug}`);
      expect(favFirst).not.toBeNull();
      expect(favFirst!.getAttribute("aria-pressed")).toBe("false");

      act(() => favFirst!.click());
      await settle();

      expect(
        byId(handle.container, `favorite-${firstPlace.slug}`)?.getAttribute(
          "aria-pressed",
        ),
      ).toBe("true");
      expect(
        JSON.parse(
          localStorage.getItem(favoritesStorageKey(destination.id)) ?? "[]",
        ),
      ).toEqual([firstPlace.id]);

      const chip = byId(handle.container, "filter-favorites");
      expect(chip).not.toBeNull();
      expect(chip!.getAttribute("role")).toBe("button");
      expect(chip!.getAttribute("aria-pressed")).toBe("false");
      expect(chip!.textContent).toContain("1");

      act(() => chip!.click());
      handle.rerender(<PlacesList />);
      await settle();

      expect(harness.params).toEqual({ saved: "1" });
      expect(placeSlugs(handle.container)).toEqual([firstPlace.slug]);
      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        "/en/widgets/places?saved=1",
      );
    } finally {
      handle.unmount();
    }
  });

  it("ignores stale favorite IDs without error or inflated count and shows empty-favorites message", async () => {
    localStorage.setItem(
      favoritesStorageKey(destination.id),
      JSON.stringify(["place-that-left-the-site"]),
    );
    harness.params = { saved: "1" };

    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      expect(placeSlugs(handle.container)).toEqual([]);
      expect(handle.container.textContent).toContain(t("places.noFavorites"));
      const chip = byId(handle.container, "filter-favorites");
      expect(chip?.textContent).toBe(t("places.favorites"));

      const clear = [
        ...handle.container.querySelectorAll<HTMLElement>('[role="button"]'),
      ].find((button) => button.textContent === t("places.clear"));
      expect(clear).toBeDefined();

      act(() => clear!.click());
      handle.rerender(<PlacesList />);
      await settle();

      expect(harness.params).toEqual({});
      expect(placeSlugs(handle.container)).toHaveLength(places.length);
    } finally {
      handle.unmount();
    }
  });

  it("preserves both kind and saved query params when switching to map", async () => {
    localStorage.setItem(
      favoritesStorageKey(destination.id),
      JSON.stringify([firstPlace.id, secondPlace.id]),
    );
    harness.params = { kind: firstPlace.category, saved: "1" };

    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      expect(byId(handle.container, "map-link")?.getAttribute("href")).toBe(
        `/en/widgets/places?kind=${firstPlace.category}&saved=1`,
      );
    } finally {
      handle.unmount();
    }
  });
});

describe("PlaceDetail favorite button", () => {
  it("saves and removes the current place with Label-in-Name accessible labeling", async () => {
    const content = resolveContent(firstPlace, "en", destination.defaultLocale);
    const handle = renderWithTheme(<PlaceDetail />);
    try {
      await settle();

      const button = byId(handle.container, "place-favorite");
      expect(button).not.toBeNull();
      expect(button!.getAttribute("role")).toBe("button");
      expect(button!.getAttribute("aria-pressed")).toBe("false");
      expect(button!.getAttribute("aria-selected")).toBeNull();
      expect(button!.textContent).toBe(t("places.favoriteSave"));
      expect(button!.getAttribute("aria-label")).toContain(
        t("places.favoriteSave"),
      );
      expect(button!.getAttribute("aria-label")).toContain(content.name);

      act(() => button!.click());
      await settle();

      expect(button!.getAttribute("aria-pressed")).toBe("true");
      expect(button!.textContent).toBe(t("places.favoriteSaved"));
      expect(button!.getAttribute("aria-label")).toContain(
        t("places.favoriteSaved"),
      );
      expect(button!.getAttribute("aria-label")).toContain(content.name);
      expect(
        JSON.parse(
          localStorage.getItem(favoritesStorageKey(destination.id)) ?? "[]",
        ),
      ).toEqual([firstPlace.id]);

      act(() => button!.click());
      await settle();

      expect(button!.getAttribute("aria-pressed")).toBe("false");
      expect(
        JSON.parse(
          localStorage.getItem(favoritesStorageKey(destination.id)) ?? "[]",
        ),
      ).toEqual([]);
    } finally {
      handle.unmount();
    }
  });
});

describe("PlacesHost map favorites filtering", () => {
  it("filters map pins to favorited places when ?saved=1 and preserves filter back to list", async () => {
    localStorage.setItem(
      favoritesStorageKey(destination.id),
      JSON.stringify([secondPlace.id, "removed-id"]),
    );
    harness.params = { saved: "1" };

    let received: MapProps | undefined;
    const widget: PlacesWidget = {
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
      filterPlaces: flagshipRegistry.places.filterPlaces,
    };

    const handle = renderWithTheme(
      <PlacesHost locale="en" t={createT("en")} widget={widget} />,
    );
    try {
      await settle();

      expect(received?.places.map((p) => p.slug)).toEqual([secondPlace.slug]);
      const header = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        expect(byId(header.container, "list-link")?.getAttribute("href")).toBe(
          "/en/places?saved=1",
        );
        expect(
          byId(header.container, "filter-favorites")?.getAttribute(
            "aria-pressed",
          ),
        ).toBe("true");
      } finally {
        header.unmount();
      }
    } finally {
      handle.unmount();
    }
  });

  it("shows empty-favorites notice on map header when ?saved=1 has zero active favorites", async () => {
    harness.params = { saved: "1" };

    let received: MapProps | undefined;
    const widget: PlacesWidget = {
      PlacesMap: (props: MapProps) => {
        received = props;
        return null;
      },
      filterPlaces: flagshipRegistry.places.filterPlaces,
    };

    const handle = renderWithTheme(
      <PlacesHost locale="en" t={createT("en")} widget={widget} />,
    );
    try {
      await settle();

      expect(received?.places).toEqual([]);
      const header = renderWithTheme(
        <LocaleProvider locale="en">{received?.header}</LocaleProvider>,
      );
      try {
        expect(header.container.textContent).toContain(t("places.noFavorites"));
      } finally {
        header.unmount();
      }
    } finally {
      handle.unmount();
    }
  });
});

describe("Privacy page favorites disclosure", () => {
  it.each(LOCALES)("states favorites stay on the phone in %s", (locale) => {
    harness.locale = locale;
    const handle = renderWithTheme(<Privacy />);
    try {
      const localeT = createT(locale);
      const expected = new Intl.DateTimeFormat(locale, {
        dateStyle: "long",
      }).format(new Date(2026, 11, 30));
      expect(handle.container.textContent).toContain(
        localeT("privacy.changed", { date: expected }),
      );
      expect(handle.container.textContent).toMatch(
        /favorite|favorito|favoris|favoriet|lieblingsort/i,
      );
    } finally {
      handle.unmount();
    }
  });
});

describe("Favorites filter native accessibility state", () => {
  it("maps active state to accessibilityState on native and omits it on web", () => {
    expect(toggleAccessibilityState("ios", true)).toEqual({ selected: true });
    expect(toggleAccessibilityState("android", false)).toEqual({
      selected: false,
    });
    expect(toggleAccessibilityState("web", true)).toBeUndefined();
    expect(toggleAccessibilityState("web", false)).toBeUndefined();
  });
});
