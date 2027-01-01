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
  /** Width of the cards' box, in the whole px the browser reports them. */
  cardWidth: () => number;
  /** The scroll box gets another width, and the cards 32 px less. */
  resize: (width: number) => Promise<void>;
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
  let viewportWidth = options.viewportWidth ?? VIEWPORT_WIDTH;
  let cardWidth = viewportWidth - 32;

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
    cardWidth: () => cardWidth,
    resize: async (width: number) => {
      viewportWidth = width;
      cardWidth = width - 32;
      await syncLayout();
    },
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

/**
 * The movement from one featured card to the next (issue #284). happy-dom
 * draws nothing, so each part of a card gets the box a browser would give it,
 * and the browser's own `animate` is replaced by a list of what was asked.
 *
 * Failure class served: a card that snaps from one layout to the other, a
 * movement that starts from where the card was before an earlier one ended,
 * a size drawn halfway that moves the borders, movement where the visitor
 * asked for none, a settled size of another kind than the browser reports
 * (so the list stops taking turns), a movement that starts again at another
 * width or under the keyboard, or the summary of a closing card that a screen
 * reader still reads.
 */
describe("the movement from one featured card to the next", () => {
  type Box = { left: number; top: number; width: number; height: number };
  /** What the browser was asked to draw between two frames of one element. */
  type Played = {
    element: Element;
    frames: Record<string, string | number>[];
    options: { duration: number; easing: string };
    /** The browser was asked to end it before it ended by itself. */
    stopped: boolean;
    /** What the browser gave back for it. */
    animation?: { onfinish: (() => void) | null; cancel: () => void };
  };
  /** A node's box and the styles that have no class, as a browser gives them. */
  type Part = { box: Box; style: Record<string, string> };

  const fileMedia = window.matchMedia;
  const real = {
    rect: Element.prototype.getBoundingClientRect,
    style: window.getComputedStyle,
  };
  let played: Played[];
  let part: ((node: Element) => Part | null) | undefined;
  /** Errors thrown inside a handler: happy-dom reports them, it does not fail. */
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(`${event.message}: ${String(event.error)}`.slice(0, 300));
  };

  const px = (value: string | number) => Number.parseFloat(String(value));
  const mix = (from: number, to: number, t: number) => from + (to - from) * t;
  const mixBox = (from: Box, to: Box, t: number): Box => ({
    left: mix(from.left, to.left, t),
    top: mix(from.top, to.top, t),
    width: mix(from.width, to.width, t),
    height: mix(from.height, to.height, t),
  });

  beforeEach(() => {
    played = [];
    part = undefined;
    errors.length = 0;
    window.addEventListener("error", onError);
    // This file's page has reduced motion on; a visitor who did not ask for
    // it gets the movement.
    window.matchMedia = ((query: string) => {
      const list = fileMedia(query);
      return /prefers-reduced-motion/.test(query)
        ? { ...list, matches: false }
        : list;
    }) as typeof window.matchMedia;
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value(
        this: Element,
        frames: Record<string, string | number>[],
        options: { duration: number; easing: string },
      ) {
        const ask: Played = { element: this, frames, options, stopped: false };
        played.push(ask);
        ask.animation = {
          onfinish: null,
          cancel() {
            ask.stopped = true;
          },
        };
        return ask.animation;
      },
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const found = part?.(this);
        return found
          ? new DOMRect(
              found.box.left,
              found.box.top,
              found.box.width,
              found.box.height,
            )
          : real.rect.call(this);
      },
    );
    // happy-dom's own declaration takes no property of ours, so a part of a
    // card answers with the few a browser would resolve for it.
    vi.spyOn(window, "getComputedStyle").mockImplementation((node) => {
      const style = part?.(node)?.style;
      return style
        ? (style as unknown as CSSStyleDeclaration)
        : real.style.call(window, node);
    });
  });

  afterEach(() => {
    window.removeEventListener("error", onError);
    vi.restoreAllMocks();
    delete (Element.prototype as { animate?: unknown }).animate;
    window.matchMedia = fileMedia;
    expect(errors).toEqual([]);
  });

  /**
   * Lets a browser draw the cards of `page`. A part has the box of its
   * layout, or, for a slug in `middle`, part of the way to the other one.
   * The browser reports a card in whole pixels; it is drawn `wider` px wider
   * and `taller` px taller than that, as on a page a fraction of a pixel wide.
   */
  function draw(
    page: Page,
    middle: Map<string, number>,
    { wider = 0, taller = 0 }: { wider?: number; taller?: number } = {},
  ) {
    const look = (node: Element): Part | null => {
      const card = page
        .cards()
        .find(
          ({ link, outer }) =>
            link === node || outer === node || link.contains(node),
        );
      if (!card) return null;
      // A large card of `middle` is drawn part of the way to its layout.
      const t = card.large ? (middle.get(card.slug) ?? 1) : 0;
      const compact = compactHeight(card.slug);
      const large = largeHeight(card.slug);
      const top = card.outer.offsetTop;
      const block = card.link.querySelector("img")?.nextElementSibling;
      const width = page.cardWidth() + wider;
      let box: Box;
      let style: Record<string, string> = {};
      if (node === card.outer) {
        box = {
          left: 0,
          top,
          width,
          height: mix(compact, large, t) + taller,
        };
        style = {
          marginLeft: `${mix(8, 0, t)}px`,
          marginRight: `${mix(8, 0, t)}px`,
        };
      } else if (node === card.link) {
        box = {
          left: 0,
          top,
          width,
          height: mix(compact, large, t) + taller,
        };
      } else if (node.tagName === "IMG") {
        box = mixBox(
          { left: 236, top: 0, width: 122, height: compact },
          { left: 0, top: 0, width: 358, height: 260 },
          t,
        );
      } else if (node.getAttribute("role") === "heading") {
        box = mixBox(
          { left: 12, top: compact / 2 - 12, width: 200, height: 25 },
          { left: 12, top: 272, width: 300, height: 30 },
          t,
        );
        style = {
          fontSize: `${mix(19, 24, t)}px`,
          lineHeight: `${mix(25, 30, t)}px`,
        };
      } else if (node === block) {
        box = mixBox(
          { left: 0, top: 0, width: 236, height: compact },
          { left: 0, top: 260, width: 358, height: large - 260 },
          t,
        );
      } else if (node.parentElement === block) {
        box = mixBox(
          { left: 12, top: 60, width: 300, height: 0 },
          { left: 12, top: 320, width: 334, height: 48 },
          t,
        );
        style = { marginTop: `${mix(-8, 0, t)}px`, opacity: `${t}` };
      } else {
        return null;
      }
      return { box: { ...box, top: top + box.top }, style };
    };
    part = look;
    // The browser reports a card in whole pixels, rounded from what it draws.
    for (const { outer } of page.cards()) {
      Object.defineProperty(outer, "offsetWidth", {
        configurable: true,
        get: () => Math.round(look(outer)!.box.width),
      });
      Object.defineProperty(outer, "offsetHeight", {
        configurable: true,
        get: () => Math.round(look(outer)!.box.height),
      });
    }
  }

  const cardOf = (page: Page, slug: string) =>
    page.cards().find(({ slug: own }) => own === slug)!;
  /** What was asked of the parts of one card. */
  const asked = (page: Page, slug: string) =>
    played.filter(({ element }) => cardOf(page, slug).outer.contains(element));
  /** The heights one card's own box was drawn at, or none. */
  const heights = (page: Page, slug: string) =>
    asked(page, slug)
      .filter(({ element }) => element === cardOf(page, slug).outer)
      .flatMap(({ frames }) => frames.map(({ height }) => px(height)));
  /** Scrolls without the layout rounds of `scrollTo`, as a frame would. */
  const scroll = async (page: Page, y: number) => {
    page.scrollState.scrollTop = y;
    await act(async () => {
      page.scrollNode.dispatchEvent(new Event("scroll"));
      await vi.advanceTimersByTimeAsync(20);
    });
  };

  it("moves the closing and the opening card on one clock when the visitor scrolls", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      // The first border of this page is at 257 px, the second at 377 px.
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      const closing = asked(page, order[0]!);
      const opening = asked(page, order[1]!);
      expect(closing.length).toBeGreaterThan(0);
      expect(opening.length).toBeGreaterThan(0);
      // No other card is asked to move.
      expect(played).toHaveLength(closing.length + opening.length);
      // Every part of both cards takes the same time in the same way.
      const clocks = new Set(
        played.map(({ options }) => `${options.duration} ${options.easing}`),
      );
      expect(clocks.size).toBe(1);
      const { duration } = played[0]!.options;
      expect(duration).toBeGreaterThanOrEqual(200);
      expect(duration).toBeLessThanOrEqual(400);
      // Each card gives what the other takes: its size for the other one.
      expect(heights(page, order[0]!)).toEqual([
        largeHeight(order[0]!),
        compactHeight(order[0]!),
      ]);
      expect(heights(page, order[1]!)).toEqual([
        compactHeight(order[1]!),
        largeHeight(order[1]!),
      ]);
    } finally {
      page.unmount();
    }
  });

  it("starts a switch during a movement from what is drawn", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      const middle = new Map<string, number>();
      draw(page, middle);
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      // The second card is part of the way open when the next border passes.
      middle.set(order[1]!, 0.75);
      await scroll(page, 380);
      expect(page.featured()).toBe(order[2]);
      const [first, second] = order;
      expect(heights(page, second!)).toEqual([
        compactHeight(second!),
        largeHeight(second!),
        mix(compactHeight(second!), largeHeight(second!), 0.75),
        compactHeight(second!),
      ]);
      const photo = asked(page, second!)
        .filter(({ element }) => element.tagName === "IMG")
        .at(-1)!
        .frames.map(({ width }) => px(width));
      expect(photo).toEqual([mix(122, 358, 0.75), 122]);
      // The card that was closing starts again with them, from where it is:
      // on one clock the three together keep their room. (This stub draws a
      // closing card closed.)
      expect(heights(page, first!)).toEqual([
        largeHeight(first!),
        compactHeight(first!),
        compactHeight(first!),
        compactHeight(first!),
      ]);
    } finally {
      page.unmount();
    }
  });

  it("keeps the choice to settled sizes while a card is moving", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      await scroll(page, 380);
      expect(page.featured()).toBe(order[2]);
      // The browser reports the second card as drawn, halfway: 180 px tall.
      const closing = cardOf(page, order[1]!).outer;
      await act(async () => {
        setBox(closing, {
          top: closing.offsetTop,
          left: 16,
          width: 358,
          height: 180,
        });
        layout.trigger();
        await vi.advanceTimersByTimeAsync(0);
      });
      // 108 px compact, it holds the third card open until the visitor goes on.
      await scroll(page, 400);
      expect(page.featured()).toBe(order[2]);
    } finally {
      page.unmount();
    }
  });

  it("changes at once with reduced motion", async () => {
    window.matchMedia = fileMedia;
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      expect(played).toHaveLength(0);
    } finally {
      page.unmount();
    }
  });

  it("changes at once when the keyboard focuses a card", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      act(() => {
        focusWithKeyboard(page.link(order[2]!));
      });
      await page.advanceFrame();
      expect(page.featured()).toBe(order[2]);
      expect(played).toHaveLength(0);
    } finally {
      page.unmount();
    }
  });

  it("changes at once for another list", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      played.length = 0;
      await page.typeSearch("praia");
      expect(page.slugs().length).toBeLessThan(order.length);
      expect(page.largeSlugs()).toHaveLength(1);
      expect(played).toHaveLength(0);
    } finally {
      page.unmount();
    }
  });

  /** Movements the browser was asked to draw and not yet asked to end. */
  const playing = () => played.filter(({ stopped }) => !stopped).length;

  it("closes the card that is drawn large when two switches come before one drawing", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      // A busy phone reports two scroll positions, and React draws once.
      await act(async () => {
        for (const y of [260, 380]) {
          page.scrollState.scrollTop = y;
          page.scrollNode.dispatchEvent(new Event("scroll"));
          vi.advanceTimersByTime(20);
        }
      });
      expect(page.featured()).toBe(order[2]);
      // The first card was the large one on the screen, so it has to close.
      expect(heights(page, order[0]!)).toEqual([
        largeHeight(order[0]!),
        compactHeight(order[0]!),
      ]);
      expect(heights(page, order[2]!)).toEqual([
        compactHeight(order[2]!),
        largeHeight(order[2]!),
      ]);
      // The second card was closed on the screen and stays so: nothing moves.
      expect(asked(page, order[1]!)).toEqual([]);
    } finally {
      page.unmount();
    }
  });

  it("does not end a movement when the one before it reports its end late", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      const before = asked(page, order[1]!);
      expect(before.length).toBeGreaterThan(1);
      const ends = before.map(({ animation }) => animation?.onfinish);
      expect(ends.every((end) => typeof end === "function")).toBe(true);
      await scroll(page, 380);
      const now = asked(page, order[1]!).filter((ask) => !before.includes(ask));
      expect(now.length).toBeGreaterThan(1);
      // The browser had queued the ends of the first movement already, one
      // for each part, when the second one started.
      await act(async () => {
        for (const end of ends) end?.();
      });
      expect(now.filter(({ stopped }) => stopped)).toEqual([]);
    } finally {
      page.unmount();
    }
  });

  it("forgets a movement that a search overtook before it was drawn", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      const field = page.scrollNode.querySelector<HTMLInputElement>(
        '[data-testid="places-search"]',
      )!;
      // The list scrolls and the visitor types, and React draws once.
      await act(async () => {
        page.scrollState.scrollTop = 260;
        page.scrollNode.dispatchEvent(new Event("scroll"));
        // Past the time in which a second scroll event would be left out.
        vi.advanceTimersByTime(200);
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(field, "farol");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await page.typeSearch("farol");
      expect(page.slugs()).toHaveLength(1);
      await scroll(page, 0);
      played.length = 0;
      await page.typeSearch("");
      expect(page.slugs()).toEqual(order);
      expect(page.featured()).toBe(order[0]);
      // The list is back as it was: nothing opens or closes.
      expect(played).toHaveLength(0);
    } finally {
      page.unmount();
    }
  });

  it("ends every movement when the visitor asks for reduced motion", async () => {
    // A preference that can change while the page is open.
    let reduced = false;
    const listeners = new Set<() => void>();
    const media = window.matchMedia;
    window.matchMedia = ((query: string) =>
      /prefers-reduced-motion/.test(query)
        ? {
            ...media(query),
            matches: reduced,
            addEventListener: (_: string, heard: () => void) =>
              void listeners.add(heard),
            removeEventListener: (_: string, heard: () => void) =>
              void listeners.delete(heard),
          }
        : media(query)) as typeof window.matchMedia;
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      expect(playing()).toBeGreaterThan(0);
      await act(async () => {
        reduced = true;
        for (const heard of listeners) heard();
      });
      expect(playing()).toBe(0);
      expect(page.featured()).toBe(order[1]);
    } finally {
      page.unmount();
    }
  });

  it("ends every movement when another width changes the featured card", async () => {
    const page = await mount();
    try {
      draw(page, new Map());
      const order = page.slugs();
      await scroll(page, 380);
      const before = page.featured();
      expect(before).not.toBe(order[0]);
      expect(playing()).toBeGreaterThan(0);
      // The page comes back to its top while its cards get another width.
      page.scrollState.scrollTop = 0;
      await page.resize(VIEWPORT_WIDTH + 100);
      await scroll(page, 0);
      const old = played.slice();
      expect(page.featured()).toBe(order[0]);
      expect(page.largeSlugs()).toHaveLength(1);
      await page.resize(VIEWPORT_WIDTH);
      expect(old.filter(({ stopped }) => !stopped)).toEqual([]);
      expect(playing()).toBe(0);
    } finally {
      page.unmount();
    }
  });

  it("leaves no blank room when a moving card leaves the list", async () => {
    const page = await mount();
    try {
      await page.typeSearch("praia");
      const found = page.slugs();
      await page.typeSearch("");
      draw(page, new Map());
      // Down the list until a card that the search below drops is opening.
      let y = 500;
      do {
        y += 60;
        played.length = 0;
        await scroll(page, y);
      } while (played.length === 0 || found.includes(page.featured()!));
      const tall = page.scrollState.contentHeight;
      await page.typeSearch("praia");
      expect(page.slugs()).toEqual(found);
      // The page is still scrolled, so another card than the first is large.
      expect(page.featured()).not.toBe(page.slugs()[0]);
      const column = page.scrollNode.firstElementChild as HTMLElement;
      expect(parseFloat(column.style.minHeight)).toBeLessThanOrEqual(tall);
    } finally {
      page.unmount();
    }
  });

  it("goes on taking turns when a card is a fraction of a pixel wide", async () => {
    // The page is 411.43 px wide. The browser reports the list as 411 px and
    // a card as 379 px, and draws the card 379.43 px wide.
    const page = await mount({}, { viewportWidth: 411 });
    try {
      const order = page.slugs();
      draw(page, new Map(), { wider: 0.43 });
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      await scroll(page, 380);
      expect(page.featured()).toBe(order[2]);
      await scroll(page, 0);
      expect(page.featured()).toBe(order[0]);
    } finally {
      page.unmount();
    }
  });

  it("keeps the size a card settles at in whole pixels, as the browser reports it", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      // Every card is drawn 0.4 px taller than the browser reports it.
      draw(page, new Map(), { taller: 0.4 });
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      await scroll(page, 0);
      expect(page.featured()).toBe(order[0]);
      // The second card closed and the browser did not report it again, so
      // what it settled at stands for it: 108 px, which puts the border of
      // the third card at 377 px. Drawn, the card is 108.4 px, and the
      // border would be at 377.4 px.
      await scroll(page, 377.2);
      expect(page.featured()).toBe(order[2]);
    } finally {
      page.unmount();
    }
  });

  it("ends a movement at another width, and does not start the old one again", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      const before = played.length;
      expect(before).toBeGreaterThan(0);
      played.length = 0;
      // The window gets wider while both cards move, and the cards with it.
      await page.resize(VIEWPORT_WIDTH + 100);
      expect(played).toHaveLength(0);
      // The list knows the size each card has now, so it goes on taking turns.
      await scroll(page, 0);
      expect(page.featured()).toBe(order[0]);
      // The next switch moves its two cards from the layouts they have now.
      played.length = 0;
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      expect(heights(page, order[1]!)).toEqual([
        compactHeight(order[1]!),
        largeHeight(order[1]!),
      ]);
      expect(heights(page, order[0]!)).toEqual([
        largeHeight(order[0]!),
        compactHeight(order[0]!),
      ]);
      expect(asked(page, order[2]!)).toEqual([]);
      await scroll(page, 380);
      expect(page.featured()).toBe(order[2]);
    } finally {
      page.unmount();
    }
  });

  it("ends every movement when the keyboard focuses the card that is opening", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      const moves = played.length;
      expect(moves).toBeGreaterThan(0);
      /** Movements still playing when the page brings the card into view. */
      let atScroll = -1;
      vi.spyOn(
        cardOf(page, order[1]!).outer,
        "scrollIntoView",
      ).mockImplementation(() => void (atScroll = playing()));
      act(() => {
        focusWithKeyboard(page.link(order[1]!));
      });
      // The choice is the same, and still both cards stop where they are.
      expect(playing()).toBe(0);
      await page.advanceFrame();
      // Nothing moves again, and the page sees the card where React put it.
      expect(played).toHaveLength(moves);
      expect(atScroll).toBe(0);
      expect(page.featured()).toBe(order[1]);
      expect(page.largeSlugs()).toEqual([order[1]]);
    } finally {
      page.unmount();
    }
  });

  it("hides the summary of a closing card from a screen reader, and draws nothing again", async () => {
    const page = await mount();
    try {
      const order = page.slugs();
      draw(page, new Map());
      const closing = order[0]!;
      const link = page.link(closing);
      const outer = link.parentElement!;
      /** The image and the links of the card. */
      const nodes = () => [...outer.querySelectorAll("img, a")];
      const before = nodes();
      await scroll(page, 260);
      expect(page.featured()).toBe(order[1]);
      // The summary stays for the movement. It is not shown, so it is not
      // read either.
      const summary = page.byId(`summary-${closing}`);
      expect(link.contains(summary)).toBe(true);
      expect(summary.getAttribute("aria-hidden")).toBe("true");
      // The card that opens is read with its summary.
      expect(
        page.byId(`summary-${order[1]!}`).getAttribute("aria-hidden"),
      ).toBeNull();
      // Same image, same link, and no other.
      expect(page.link(closing)).toBe(link);
      expect(nodes()).toEqual(before);
    } finally {
      page.unmount();
    }
  });
});
