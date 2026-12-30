// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resolveContent,
  type DestinationData,
  type Result,
} from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";

/**
 * Scroll-featured places list (issue #259).
 *
 * Failure class served: a static list that only ever features its first card,
 * a featured switch that remounts the photo/link and loses focus, a range
 * read from the drawn page that flips cards at the end, or a keyboard/pointer
 * change that scrolls the page or steals focus.
 *
 * happy-dom does not lay anything out: ResizeObserver is stubbed before
 * react-native-web is imported, and every observed node gets a fixed box.
 * react-native-web measures in a setTimeout(0), so layout syncs happen inside
 * fake timers advanced by 0 ms.
 */

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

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

const layout = vi.hoisted(() => {
  type Record = {
    callback: ResizeObserverCallback;
    nodes: Set<Element>;
  };
  const records = new Set<Record>();
  class StubResizeObserver {
    private readonly record: Record;
    constructor(callback: ResizeObserverCallback) {
      this.record = { callback, nodes: new Set() };
      records.add(this.record);
    }
    observe(node: Element) {
      this.record.nodes.add(node);
    }
    unobserve(node: Element) {
      this.record.nodes.delete(node);
    }
    disconnect() {
      this.record.nodes.clear();
      records.delete(this.record);
    }
  }
  const global = globalThis as unknown as {
    ResizeObserver: typeof StubResizeObserver;
  };
  global.ResizeObserver = StubResizeObserver;
  if (typeof window !== "undefined") {
    (
      window as unknown as { ResizeObserver: typeof StubResizeObserver }
    ).ResizeObserver = StubResizeObserver;
  }
  return {
    nodes(): Set<Element> {
      const all = new Set<Element>();
      for (const record of records) {
        for (const node of record.nodes) all.add(node);
      }
      return all;
    },
    trigger() {
      for (const record of [...records]) {
        if (record.nodes.size === 0) continue;
        const entries = [...record.nodes].map(
          (target) =>
            ({
              target,
              contentRect: {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
              },
            }) as unknown as ResizeObserverEntry,
        );
        record.callback(entries, {} as ResizeObserver);
      }
    },
  };
});

const harness = vi.hoisted(() => {
  const state = {
    /** Returned in order; the seed consumes the first entry. */
    queue: [] as unknown[],
    fallback: undefined as unknown,
    calls: 0,
    online: true,
    /** What the address holds after the "?". */
    params: {} as Record<string, string | undefined>,
  };
  return {
    state,
    load: () => {
      state.calls += 1;
      return state.queue.length > 0 ? state.queue.shift() : state.fallback;
    },
  };
});

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => harness.load(),
}));

vi.mock("@/lib/net", () => ({
  isOnline: () => harness.state.online,
  subscribeOnline: () => () => {},
}));

vi.mock("@/generated/registry", async () => ({
  registry: (await import("@guia-la/testing/widgets")).flagshipRegistry,
}));

vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock("expo-router", async () => {
  const { cloneElement, createElement, isValidElement } = await import("react");
  return {
    Link: ({ href, children }: { href?: unknown; children?: ReactNode }) =>
      isValidElement(children)
        ? cloneElement(children as ReactElement<{ href?: unknown }>, { href })
        : createElement("a", { href }, children),
    useLocalSearchParams: () => ({ locale: "en", ...harness.state.params }),
    useRouter: () => ({
      setParams: (params: Record<string, string | undefined>) => {
        const merged: Record<string, string | undefined> = {
          ...harness.state.params,
          ...params,
        };
        for (const [key, value] of Object.entries(merged)) {
          if (value === undefined) delete merged[key];
        }
        harness.state.params = merged;
      },
    }),
  };
});

const { default: PlacesList } = await import("@/app/[locale]/places/index");

const t = createT("en");

const destination = loadFixture("cotijuba", "destination");
const categories = loadFixture("cotijuba", "categories");
const places = loadFixture("cotijuba", "places");
const filled: DestinationData = { destination, categories, places };
const filledResult: Result<DestinationData> = { ok: true, value: filled };

/** The phone size the feature is designed for. */
const VIEWPORT_WIDTH = 390;
const VIEWPORT_HEIGHT = 844;
const GAP = 12;
const LIST_TOP = 300;
const FIRST_CARD_TOP = 36;
const LIST_BOTTOM = 200;
const BELOW_LIST = 260;

const placeIndex = new Map(places.map((place, index) => [place.slug, index]));

function compactHeight(slug: string): number {
  return 96 + ((placeIndex.get(slug) ?? 0) % 3) * 12;
}

function largeHeight(slug: string): number {
  return 240 + ((placeIndex.get(slug) ?? 0) % 4) * 16;
}

type LayoutOptions = {
  listTop?: number;
  firstCardTop?: number;
  listBottom?: number;
  belowList?: number;
  viewportHeight?: number;
  viewportWidth?: number;
};

type Card = {
  slug: string;
  link: HTMLElement;
  outer: HTMLElement;
  large: boolean;
};

type Page = {
  container: HTMLElement;
  scrollNode: HTMLElement;
  slugs: () => string[];
  cards: () => Card[];
  largeSlugs: () => string[];
  featured: () => string | undefined;
  byId: (id: string) => HTMLElement;
  link: (slug: string) => HTMLElement;
  syncLayout: () => Promise<void>;
  advanceFrame: () => Promise<void>;
  scrollTo: (y: number) => Promise<void>;
  scrollToEnd: () => Promise<void>;
  maxScroll: () => number;
  scrollState: {
    contentHeight: number;
    scrollTop: number;
    writes: number;
    counting: boolean;
  };
  scrollToSpy: ReturnType<typeof vi.fn>;
  scrollSpy: ReturnType<typeof vi.fn>;
  typeSearch: (text: string) => Promise<void>;
  unmount: () => void;
};

function defineNumberProperty(element: Element, name: string, value: number) {
  Object.defineProperty(element, name, {
    configurable: true,
    get: () => value,
  });
}

function setBox(
  element: Element,
  box: { top: number; left?: number; width: number; height: number },
) {
  Object.defineProperty(element, "offsetParent", {
    configurable: true,
    get: () => null,
  });
  defineNumberProperty(element, "offsetTop", box.top);
  defineNumberProperty(element, "offsetLeft", box.left ?? 0);
  defineNumberProperty(element, "offsetWidth", box.width);
  defineNumberProperty(element, "offsetHeight", box.height);
  defineNumberProperty(element, "clientTop", 0);
  defineNumberProperty(element, "clientLeft", 0);
}

async function settlePromises(): Promise<void> {
  for (let tick = 0; tick < 4; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function mount(
  params: Record<string, string | undefined> = {},
  options: LayoutOptions = {},
): Promise<Page> {
  const listTop = options.listTop ?? LIST_TOP;
  const firstCardTop = options.firstCardTop ?? FIRST_CARD_TOP;
  const listBottom = options.listBottom ?? LIST_BOTTOM;
  const belowList = options.belowList ?? BELOW_LIST;
  const viewportHeight = options.viewportHeight ?? VIEWPORT_HEIGHT;
  const viewportWidth = options.viewportWidth ?? VIEWPORT_WIDTH;
  const cardWidth = viewportWidth - 32;

  harness.state.params = { ...params };
  const handle = renderWithTheme(<PlacesList />);
  await settlePromises();

  const container = handle.container;
  const foundScroll = container.querySelector<HTMLElement>(
    '[data-testid="places-list"]',
  );
  if (!foundScroll) throw new Error("places-list ScrollView was not rendered");
  const scrollNode: HTMLElement = foundScroll;

  const scrollState = {
    contentHeight: 0,
    scrollTop: 0,
    writes: 0,
    counting: false,
  };

  Object.defineProperty(scrollNode, "scrollTop", {
    configurable: true,
    get: () => scrollState.scrollTop,
    set: (next: number) => {
      if (scrollState.counting) scrollState.writes += 1;
      scrollState.scrollTop = Number(next);
    },
  });
  Object.defineProperty(scrollNode, "scrollHeight", {
    configurable: true,
    get: () => scrollState.contentHeight,
  });
  Object.defineProperty(scrollNode, "clientHeight", {
    configurable: true,
    get: () => viewportHeight,
  });
  Object.defineProperty(scrollNode, "clientWidth", {
    configurable: true,
    get: () => viewportWidth,
  });
  Object.defineProperty(scrollNode, "scrollWidth", {
    configurable: true,
    get: () => viewportWidth,
  });

  const scrollToSpy = vi.fn();
  const scrollSpy = vi.fn();
  Object.defineProperty(scrollNode, "scrollTo", {
    configurable: true,
    writable: true,
    value: scrollToSpy,
  });
  Object.defineProperty(scrollNode, "scroll", {
    configurable: true,
    writable: true,
    value: scrollSpy,
  });

  const cards = (): Card[] =>
    [
      ...container.querySelectorAll<HTMLElement>('a[data-testid^="place-"]'),
    ].map((link) => {
      const testId = link.getAttribute("data-testid") ?? "";
      const slug = testId.slice("place-".length);
      const outer = link.parentElement;
      if (!outer) throw new Error(`place link ${slug} has no card View`);
      return {
        slug,
        link,
        outer,
        large: link.querySelector("h2") !== null,
      };
    });

  const slugs = () => cards().map(({ slug }) => slug);
  const largeSlugs = () =>
    cards()
      .filter(({ large }) => large)
      .map(({ slug }) => slug);
  const featured = () => largeSlugs()[0];
  const byId = (id: string) => {
    const node = container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!node) throw new Error(`no element with testID ${id}`);
    return node;
  };

  function applyGeometry() {
    const current = cards();
    const positions = new Map<Element, { y: number; height: number }>();
    let y = firstCardTop;
    for (const card of current) {
      const height = card.large
        ? largeHeight(card.slug)
        : compactHeight(card.slug);
      positions.set(card.outer, { y, height });
      y += height + GAP;
    }
    const listHeight = current.length > 0 ? y - GAP + listBottom : listBottom;
    const contentHeight = listTop + listHeight + belowList;
    scrollState.contentHeight = contentHeight;

    const listView = current[0]?.outer.parentElement ?? null;
    setBox(scrollNode, {
      top: 0,
      left: 0,
      width: viewportWidth,
      height: viewportHeight,
    });
    if (listView) {
      setBox(listView, {
        top: listTop,
        left: 0,
        width: viewportWidth,
        height: listHeight,
      });
      // The column that holds the whole page is measured directly.
      listView.parentElement!.getBoundingClientRect = () =>
        new DOMRect(0, 0, viewportWidth, contentHeight);
    }
    for (const [outer, position] of positions) {
      setBox(outer, {
        top: listTop + position.y,
        left: 16,
        width: cardWidth,
        height: position.height,
      });
    }
    for (const node of layout.nodes()) {
      if (node === scrollNode || node === listView) continue;
      if (positions.has(node)) continue;
      setBox(node, {
        top: 0,
        left: 0,
        width: viewportWidth,
        height: contentHeight,
      });
    }
  }

  async function syncLayout(): Promise<void> {
    for (let round = 0; round < 5; round += 1) {
      await act(async () => {
        applyGeometry();
        layout.trigger();
        await vi.advanceTimersByTimeAsync(0);
        await Promise.resolve();
      });
    }
  }

  await syncLayout();

  async function advanceFrame(): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
    });
    await syncLayout();
  }

  const maxScroll = () =>
    Math.max(0, scrollState.contentHeight - viewportHeight);

  async function scrollTo(y: number): Promise<void> {
    scrollState.scrollTop = Math.max(0, Math.min(y, maxScroll()));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
      scrollNode.dispatchEvent(new Event("scroll"));
    });
    await syncLayout();
  }

  async function scrollToEnd(): Promise<void> {
    for (let pass = 0; pass < 3; pass += 1) {
      scrollState.scrollTop = maxScroll();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
        scrollNode.dispatchEvent(new Event("scroll"));
      });
      await syncLayout();
    }
  }

  async function typeSearch(text: string): Promise<void> {
    const field = byId("places-search") as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await syncLayout();
  }

  return {
    container,
    scrollNode,
    slugs,
    cards,
    largeSlugs,
    featured,
    byId,
    link: (slug) => byId(`place-${slug}`),
    syncLayout,
    advanceFrame,
    scrollTo,
    scrollToEnd,
    maxScroll,
    scrollState,
    scrollToSpy,
    scrollSpy,
    typeSearch,
    unmount: () => handle.unmount(),
  };
}

/** Mouse pointer entering a card, as the browser reports it. */
function pointAt(element: Element) {
  element.dispatchEvent(
    new PointerEvent("pointerover", {
      bubbles: true,
      pointerType: "mouse",
    }),
  );
}

function focusWithKeyboard(element: HTMLElement) {
  element.focus();
}

beforeEach(() => {
  // Not setSystemTime: a start later than the set time makes a frame take
  // longer than 16 ms, so the tests would fail once that date has passed.
  vi.useFakeTimers({ now: new Date("2026-12-30T12:00:00Z") });
  harness.state.queue = [];
  harness.state.fallback = filledResult;
  harness.state.calls = 0;
  harness.state.online = true;
  harness.state.params = {};
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("places list featured card on scroll", () => {
  it("moves the featured card card by card down and up, keeping one large and the link order", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      expect(order).toHaveLength(places.length);
      expect(page.featured()).toBe(order[0]);
      expect(page.largeSlugs()).toEqual([order[0]]);

      const seenDown: string[] = [];
      const recordDown = () => {
        expect(page.largeSlugs()).toHaveLength(1);
        const featured = page.featured()!;
        if (seenDown.at(-1) !== featured) seenDown.push(featured);
        expect(page.slugs()).toEqual(order);
      };
      recordDown();

      const downEnd = page.maxScroll();
      for (let y = 0; y <= downEnd; y += 24) {
        await page.scrollTo(y);
        recordDown();
      }
      await page.scrollToEnd();
      recordDown();
      expect(page.featured()).toBe(order.at(-1));
      expect(seenDown).toEqual(order);

      const seenUp: string[] = [];
      const recordUp = () => {
        expect(page.largeSlugs()).toHaveLength(1);
        const featured = page.featured()!;
        if (seenUp.at(-1) !== featured) seenUp.push(featured);
        expect(page.slugs()).toEqual(order);
      };
      recordUp();

      const upStart = page.maxScroll();
      for (let y = upStart; y >= 0; y -= 24) {
        await page.scrollTo(y);
        recordUp();
      }
      await page.scrollTo(0);
      recordUp();
      expect(page.featured()).toBe(order[0]);
      expect(seenUp).toEqual([...order].reverse());
    } finally {
      page.unmount();
    }
  });

  it("features the last card at the end of the page", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      await page.scrollToEnd();
      expect(page.largeSlugs()).toEqual([order.at(-1)]);
    } finally {
      page.unmount();
    }
  });

  it("features the last card at the end of a list filtered by ?kind=", async () => {
    const page = await mount({ kind: "beach" });
    try {
      const order = page.slugs();
      expect(order).toEqual(
        places
          .filter(({ category }) => category === "beach")
          .map(({ slug }) => slug),
      );
      expect(page.featured()).toBe(order[0]);
      await page.scrollToEnd();
      expect(page.largeSlugs()).toEqual([order.at(-1)]);
    } finally {
      page.unmount();
    }
  });

  it("features the last card at the end of the list after a search", async () => {
    const page = await mount();
    try {
      await page.typeSearch("praia");
      const order = page.slugs();
      expect(order.length).toBeGreaterThan(1);
      expect(page.featured()).toBe(order[0]);
      await page.scrollToEnd();
      expect(page.largeSlugs()).toEqual([order.at(-1)]);
    } finally {
      page.unmount();
    }
  });

  it("does not write scrollTop or call scrollTo while scrolling", async () => {
    const page = await mount();
    const windowScrollTo = vi.spyOn(window, "scrollTo");
    try {
      page.scrollState.counting = true;
      await page.scrollTo(300);
      await page.scrollToEnd();
      await page.scrollTo(300);
      await page.scrollTo(0);
      page.scrollState.counting = false;

      expect(page.scrollState.writes).toBe(0);
      expect(page.scrollToSpy).not.toHaveBeenCalled();
      expect(page.scrollSpy).not.toHaveBeenCalled();
      expect(windowScrollTo).not.toHaveBeenCalled();
    } finally {
      windowScrollTo.mockRestore();
      page.unmount();
    }
  });
});

describe("places list featured card nodes and focus", () => {
  it("renders the first card large and every place link in server HTML", () => {
    const html = renderToStaticMarkup(<PlacesList />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const links = [
      ...doc.querySelectorAll<HTMLAnchorElement>('a[data-testid^="place-"]'),
    ];
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      places.map((place) => `/en/places/${place.slug}`),
    );
    expect(links[0]?.querySelector("h2")).not.toBeNull();
    expect(doc.querySelectorAll("h2")).toHaveLength(1);
    for (const place of places) {
      const content = resolveContent(place, "en", destination.defaultLocale);
      expect(doc.body.textContent).toContain(content.name);
    }
    expect(doc.body.textContent).toContain(
      t("places.count", { count: places.length }),
    );
  });

  it("keeps the link and image of a card the same DOM nodes across a switch", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      const firstSlug = order[0]!;
      const secondSlug = order[1]!;
      const firstLink = page.link(firstSlug);
      const firstImage = firstLink.querySelector("img");
      const secondLink = page.link(secondSlug);
      const secondImage = secondLink.querySelector("img");
      expect(firstImage).not.toBeNull();
      expect(secondImage).not.toBeNull();

      await page.scrollTo(300);
      expect(page.featured()).toBe(secondSlug);

      expect(document.contains(firstLink)).toBe(true);
      expect(document.contains(secondLink)).toBe(true);
      expect(page.link(firstSlug)).toBe(firstLink);
      expect(page.link(secondSlug)).toBe(secondLink);
      expect(firstLink.querySelector("img")).toBe(firstImage);
      expect(secondLink.querySelector("img")).toBe(secondImage);
    } finally {
      page.unmount();
    }
  });

  it("features the card whose link or favorite button gets keyboard focus and keeps that element focused", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      const linkSlug = order[2]!;
      const link = page.link(linkSlug);
      act(() => {
        focusWithKeyboard(link);
      });
      await page.advanceFrame();
      expect(page.largeSlugs()).toEqual([linkSlug]);
      expect(document.activeElement).toBe(link);

      const favoriteSlug = order[0]!;
      const favorite = page.byId(`favorite-${favoriteSlug}`);
      act(() => {
        focusWithKeyboard(favorite);
      });
      await page.advanceFrame();
      expect(page.largeSlugs()).toEqual([favoriteSlug]);
      expect(document.activeElement).toBe(favorite);
    } finally {
      page.unmount();
    }
  });

  it("brings a focused card into view, holds it for a small scroll and releases it on a larger one", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      const slug = order[2]!;
      const card = page.cards().find(({ slug: own }) => own === slug)!;
      const scrollIntoView = vi.spyOn(card.outer, "scrollIntoView");
      try {
        act(() => {
          focusWithKeyboard(page.link(slug));
        });
        await page.advanceFrame();
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
        expect(page.largeSlugs()).toEqual([slug]);

        await page.scrollTo(40);
        expect(page.largeSlugs()).toEqual([slug]);

        await page.scrollTo(300);
        expect(page.featured()).toBe(order[1]);
      } finally {
        scrollIntoView.mockRestore();
      }
    } finally {
      page.unmount();
    }
  });

  it("ignores focus that is not :focus-visible", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      const target = page.link(order[2]!);
      const originalMatches = target.matches.bind(target);
      Object.defineProperty(target, "matches", {
        configurable: true,
        value: (selector: string) =>
          selector.includes("focus-visible")
            ? false
            : originalMatches(selector),
      });
      act(() => {
        focusWithKeyboard(target);
      });
      await page.syncLayout();
      expect(page.featured()).toBe(order[0]);
      expect(page.largeSlugs()).toEqual([order[0]]);
      expect(document.activeElement).toBe(target);
    } finally {
      page.unmount();
    }
  });
});

describe("places list that fits without scrolling", () => {
  const short: LayoutOptions = {
    listTop: 120,
    firstCardTop: 20,
    listBottom: 0,
    belowList: 0,
  };

  it("keeps the first card featured, but points and keyboard focus feature another card", async () => {
    const page = await mount({ kind: "beach" }, short);
    try {
      const order = page.slugs();
      expect(order.length).toBeGreaterThan(1);
      expect(page.featured()).toBe(order[0]);

      act(() => {
        pointAt(page.link(order[1]!));
      });
      await page.syncLayout();
      expect(page.largeSlugs()).toEqual([order[1]]);

      const link = page.link(order[2]!);
      act(() => {
        focusWithKeyboard(link);
      });
      await page.syncLayout();
      expect(page.largeSlugs()).toEqual([order[2]]);
      expect(document.activeElement).toBe(link);
    } finally {
      page.unmount();
    }
  });

  it("ignores a mouse pointer while the page can scroll", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      await page.scrollTo(0);
      act(() => {
        pointAt(page.link(order[1]!));
      });
      await page.syncLayout();
      expect(page.largeSlugs()).toEqual([order[0]]);
    } finally {
      page.unmount();
    }
  });
});
