// @vitest-environment happy-dom
import { act } from "react";
import type { FocusEvent, LayoutChangeEvent, PointerEvent } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

import { useFeaturedCard } from "./use-featured-card";

/**
 * What the places page cannot show in featured-card.dom.test.tsx: a page that
 * grows by itself, and a list that changes while the page is scrolled. The
 * hook's own handlers get the sizes the page would report.
 */

const VIEWPORT = 800;
const WIDTH = 390;
/** Of a compact card; the large one is 16 px wider. */
const CARD_WIDTH = 342;

/**
 * What a card gets from the hook for the movement of a switch (issue #284):
 * where it was drawn when the choice changed, and a way to say when it is
 * still and what size it settled at.
 */
type Movement = {
  move?:
    | {
        settled: (node: HTMLElement, width: number, height: number) => void;
        done: () => void;
      }
    | undefined;
  /** A card tells how it is drawn now; one that is gone answers null. */
  register?: ((read: () => unknown) => void) | undefined;
};

/** `measured: false` leaves out the first sizes of the cards. */
function setup(
  ids: string[],
  { width = WIDTH, cardWidth = CARD_WIDTH, measured = true } = {},
) {
  let hook!: ReturnType<typeof useFeaturedCard>;
  function Probe({ shown }: { shown: string[] }) {
    hook = useFeaturedCard(shown, 12);
    return null;
  }
  const handle = renderWithTheme(<Probe shown={ids} />);
  const box = (y: number, width: number, height: number) =>
    ({
      nativeEvent: { layout: { x: 0, y, width, height } },
    }) as LayoutChangeEvent;
  type Size = { height?: number; width?: number; at?: number };
  /** One card, now at place `at`, reports to the handler of `from`. */
  const layCard = (index: number, size: Size = {}, from = hook) => {
    const { large, onLayout } = from.cardProps(index);
    const { height = 100, width: own = cardWidth, at = index } = size;
    onLayout(box(36 + at * 112, large ? own + 16 : own, height));
  };
  const layCards = (count: number, size?: Size) =>
    act(() => {
      for (let index = 0; index < count; index += 1) layCard(index, size);
    });
  // As the browser gives them: the cards, their list, then the page around it.
  if (measured) layCards(ids.length);
  act(() => {
    hook.listProps.onLayout(box(300, width, 1000));
    hook.scrollProps.onLayout(box(0, width, VIEWPORT));
  });
  const scroller = { scrollTop: 0 } as unknown as HTMLElement;
  (hook.scrollProps.ref as unknown as { current: HTMLElement | null }).current =
    scroller;
  /** What the page shows, without the room the hook adds after it. */
  let column = 0;
  (hook.columnRef as unknown as { current: unknown }).current = {
    getBoundingClientRect: () => ({ height: column }),
  };
  return {
    featured: () => hook.featured,
    props: (index: number) => hook.cardProps(index) as unknown as Movement,
    minHeight: () => hook.scrollProps.contentContainerStyle.minHeight,
    grow: (content: number) => {
      column = content;
      act(() => hook.scrollProps.onContentSizeChange(WIDTH, content));
    },
    resize: (width: number) =>
      act(() => hook.scrollProps.onLayout(box(0, width, VIEWPORT))),
    layoutCards: layCards,
    layoutCard: (index: number, size?: Size) => act(() => layCard(index, size)),
    layoutList: (y: number) =>
      act(() => hook.listProps.onLayout(box(y, width, 1000))),
    /** Sizes that will reach the handlers of the render of this moment. */
    lateLayout: () => {
      const from = hook;
      return (index: number, at: number) =>
        act(() => layCard(index, { at }, from));
    },
    scroll: (
      y: number,
      content: number,
      shown = content,
      viewport = VIEWPORT,
    ) => {
      column = shown;
      scroller.scrollTop = y;
      return act(() =>
        hook.scrollProps.onScroll({
          nativeEvent: {
            contentOffset: { x: 0, y },
            contentSize: { width: WIDTH, height: content },
            layoutMeasurement: { width: WIDTH, height: viewport },
          },
        } as Parameters<typeof hook.scrollProps.onScroll>[0]),
      );
    },
    point: (index: number) =>
      act(() =>
        hook.cardProps(index).onPointerEnter({
          nativeEvent: { pointerType: "mouse" },
        } as unknown as PointerEvent),
      ),
    /** `knows` is false in a browser without :focus-visible. */
    focus: async (index: number, knows = true) => {
      const card = {
        scrollIntoView: vi.fn(),
      } as unknown as HTMLElement;
      const target = {
        matches: (selector: string) => {
          if (!knows) throw new SyntaxError(`unknown selector ${selector}`);
          return selector === ":focus-visible";
        },
      } as unknown as Element;
      act(() => {
        hook.cardProps(index).onFocus({
          target,
          currentTarget: card,
        } as unknown as FocusEvent);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16);
      });
      return card;
    },
    show: (next: string[]) => handle.rerender(<Probe shown={next} />),
    unmount: () => handle.unmount(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useFeaturedCard", () => {
  it("features every card of a page that fitted before it grew", () => {
    const page = setup(["a", "b", "c"]);
    page.grow(VIEWPORT);
    // The offline panel under the list comes later and makes it scroll.
    page.grow(VIEWPORT + 48);
    const seen = new Set<number>();
    for (let y = 0; y <= 48; y += 4) {
      page.scroll(y, VIEWPORT + 48);
      seen.add(page.featured());
    }
    expect([...seen]).toEqual([0, 1, 2]);
    page.unmount();
  });

  it("does not flip near the end when a switch makes the page longer", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 100);
    page.scroll(100, VIEWPORT + 100);
    expect(page.featured()).toBe(2);
    page.grow(VIEWPORT + 160);
    expect(page.featured()).toBe(2);
    page.unmount();
  });

  it("keeps the page as tall as it was at a switch, for this list and width", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 400);
    expect(page.minHeight()).toBeUndefined();
    page.scroll(260, VIEWPORT + 400);
    expect(page.featured()).toBe(1);
    expect(page.minHeight()).toBe(VIEWPORT + 400);
    // The open card is smaller than the first one: the room makes up for it.
    page.scroll(400, VIEWPORT + 400, VIEWPORT + 376);
    expect(page.featured()).toBe(2);
    expect(page.minHeight()).toBe(VIEWPORT + 400);
    page.resize(WIDTH + 100);
    expect(page.minHeight()).toBeUndefined();
    page.layoutCards(3);
    page.scroll(0, VIEWPORT + 376);
    expect(page.minHeight()).toBe(VIEWPORT + 376);
    page.show(["b", "c"]);
    expect(page.minHeight()).toBeUndefined();
    page.unmount();
  });

  it("chooses again for another list while the page stays scrolled", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 400);
    page.scroll(400, VIEWPORT + 400);
    expect(page.featured()).toBe(2);
    // Both cards stay, so no size is reported.
    page.show(["b", "c"]);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("keeps the card open when the first one turns out taller than the others", () => {
    const page = setup(["a", "b", "c"]);
    page.layoutList(364);
    page.layoutCard(1, { height: 96 });
    page.layoutCard(2, { height: 96 });
    page.scroll(310, VIEWPORT + 2000);
    expect(page.featured()).toBe(1);
    // It closes, and only now its compact height is known.
    page.layoutCard(0, { height: 200 });
    page.layoutCard(1, { height: 300 });
    page.layoutList(364);
    expect(page.featured()).toBe(1);
    page.scroll(311, VIEWPORT + 2000);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("chooses for a list with other cards once the last of them is measured", () => {
    for (const order of [
      [0, 1, 2],
      [2, 1, 0],
    ]) {
      const page = setup(["a", "b", "c"]);
      page.scroll(300, VIEWPORT + 2000);
      expect(page.featured()).toBe(1);
      page.show(["x", "y", "z"]);
      expect(page.featured()).toBe(0);
      for (const index of order) page.layoutCard(index);
      expect(page.featured()).toBe(1);
      // The list itself can report a new place after its cards.
      page.layoutList(180);
      expect(page.featured()).toBe(2);
      page.unmount();
    }
  });

  it("chooses for a list that shares cards when only the new one is measured", () => {
    const page = setup(["a", "b", "c"]);
    page.layoutCard(2, { height: 200 });
    page.scroll(300, VIEWPORT + 2000);
    // The first card is still large and counts as tall as the third.
    expect(page.featured()).toBe(0);
    page.show(["a", "b", "d"]);
    expect(page.featured()).toBe(0);
    page.layoutCard(2);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("goes on after a shared list in which nothing else changed its size", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(8, VIEWPORT + 2000);
    page.show(["a", "b", "d"]);
    page.layoutCard(2);
    for (const [y, index] of [
      [300, 1],
      [400, 2],
      [0, 0],
    ] as const) {
      page.scroll(y, VIEWPORT + 2000);
      expect(page.featured()).toBe(index);
    }
    page.unmount();
  });

  it("uses sizes that reach the handlers of the list before", () => {
    const page = setup(["a", "b", "c", "d"], { measured: false });
    const late = page.lateLayout();
    // The exported page holds every place; the address filters it on waking.
    page.show(["b", "c", "d"]);
    for (const index of [1, 2, 3]) late(index, index - 1);
    page.scroll(300, VIEWPORT + 2000);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("follows cards that get another width, once the compact ones are measured", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(400, VIEWPORT + 2000);
    expect(page.featured()).toBe(2);
    page.resize(320);
    // Narrower rows wrap: the third card now starts 100 px lower.
    page.layoutCard(0, { width: 272, height: 150 });
    expect(page.featured()).toBe(2);
    // The large card has no compact height to wait for.
    page.layoutCard(1, { width: 272, height: 150 });
    expect(page.featured()).toBe(1);
    page.layoutCard(2, { width: 272, height: 400 });
    expect(page.featured()).toBe(1);
    page.scroll(500, VIEWPORT + 2000);
    expect(page.featured()).toBe(2);
    page.scroll(0, VIEWPORT + 2000);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("goes on after a resize that leaves the cards as wide as they were", () => {
    const page = setup(["a", "b", "c"], { width: 800, cardWidth: 432 });
    for (const width of [800, 1400, 1280]) {
      page.resize(width);
      const seen: number[] = [];
      for (const y of [0, 300, 2000, 300, 0]) {
        page.scroll(y, VIEWPORT + 2000);
        seen.push(page.featured());
      }
      expect(seen).toEqual([0, 1, 2, 1, 0]);
    }
    page.unmount();
  });

  it("opens a card on Tab after the mouse moved, without :focus-visible", async () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(8, VIEWPORT + 2000);
    document.dispatchEvent(new Event("pointerdown"));
    page.point(1);
    document.dispatchEvent(new Event("keydown"));
    page.point(1);
    await page.focus(2, false);
    expect(page.featured()).toBe(2);
    page.unmount();
  });

  it("leaves a pressed card closed after a scroll, without :focus-visible", async () => {
    const page = setup(["a", "b", "c"]);
    document.dispatchEvent(new Event("keydown"));
    page.scroll(8, VIEWPORT + 2000);
    document.dispatchEvent(new Event("pointerdown"));
    await page.focus(2, false);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("drops the choice when the list changes away and back", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 400);
    page.scroll(400, VIEWPORT + 400);
    expect(page.featured()).toBe(2);
    page.show(["x"]);
    expect(page.featured()).toBe(0);
    page.scroll(0, VIEWPORT + 400);
    page.show(["a", "b", "c"]);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("makes a list that fits scroll on a touchscreen, and only there", () => {
    const heights = [true, false].map((matches) => {
      const media = vi
        .spyOn(window, "matchMedia")
        .mockReturnValue({ matches } as MediaQueryList);
      const page = setup(["a", "b"]);
      const minHeight = page.minHeight();
      page.unmount();
      media.mockRestore();
      return minHeight;
    });
    // 32 px for each card and the 8 px before the end.
    expect(heights).toEqual([VIEWPORT + 72, undefined]);
  });

  it("releases a keyboard hold when the visitor scrolls back to the top", async () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(50, VIEWPORT + 400);
    await page.focus(1);
    expect(page.featured()).toBe(1);
    page.scroll(0, VIEWPORT + 400);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("releases a keyboard hold when the visitor scrolls to the end", async () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(340, VIEWPORT + 400);
    await page.focus(1);
    expect(page.featured()).toBe(1);
    page.scroll(400, VIEWPORT + 400);
    expect(page.featured()).toBe(2);
    page.unmount();
  });

  it("releases a hold within a share of a page that scrolls only 40 px", async () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(20, VIEWPORT + 40);
    await page.focus(0);
    expect(page.featured()).toBe(0);
    page.scroll(31, VIEWPORT + 40);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("ignores a card passing under the mouse on a page that scrolls", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(8, VIEWPORT + 90);
    page.point(2);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("lets the mouse point again on a list that fits after a taller card opened", () => {
    const page = setup(["a", "b", "c"]);
    page.grow(VIEWPORT);
    page.point(1);
    page.grow(VIEWPORT + 40);
    page.scroll(40, VIEWPORT + 40);
    expect(page.featured()).toBe(2);
    page.point(1);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("keeps pointing while a mouse hold overflows the page and releases it on a short scroll", async () => {
    const page = setup(["a", "b", "c"]);
    page.grow(VIEWPORT);
    page.point(1);
    expect(page.featured()).toBe(1);
    page.grow(VIEWPORT + 40);
    page.point(2);
    expect(page.featured()).toBe(2);
    page.point(1);
    expect(page.featured()).toBe(1);
    page.scroll(40, VIEWPORT + 40);
    expect(page.featured()).toBe(2);
    page.scroll(0, VIEWPORT + 40);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  /**
   * A card of the list that can say how it is drawn (issue #284). The hook
   * alone draws nothing, so the card answers with any box.
   */
  function drawn(page: ReturnType<typeof setup>) {
    const read = () => ({ card: { left: 0, top: 0, width: 342, height: 100 } });
    for (const index of [0, 1, 2, 3]) page.props(index).register?.(read);
  }

  it("keeps the page at the height it settles at while cards are moving", () => {
    const page = setup(["a", "b", "c", "d"]);
    drawn(page);
    page.grow(1200);
    page.scroll(0, 1200);
    page.scroll(260, 1200);
    expect(page.featured()).toBe(1);
    expect(page.minHeight()).toBe(1200);
    // The two cards settle at 96 and 300 px. Halfway they are drawn at 150
    // and 100, and the page around them at 1248 px.
    const node = (height: number) =>
      ({ getBoundingClientRect: () => ({ height }) }) as unknown as HTMLElement;
    page.props(0).move?.settled(node(150), 342, 96);
    page.props(1).move?.settled(node(100), 358, 300);
    page.grow(1248);
    page.scroll(400, 1248);
    expect(page.featured()).toBe(3);
    // 1248 px as drawn, with the 54 the first card still gives and the 200
    // the second one still takes.
    expect(page.minHeight()).toBe(1394);
    page.unmount();
  });

  it("counts a card's size again only once it is still", () => {
    const page = setup(["a", "b", "c", "d"]);
    drawn(page);
    page.scroll(260, VIEWPORT + 2000);
    expect(page.featured()).toBe(1);
    page.scroll(380, VIEWPORT + 2000);
    expect(page.featured()).toBe(2);
    page.props(1).move?.settled(
      {
        getBoundingClientRect: () => ({ height: 170 }),
      } as unknown as HTMLElement,
      342,
      96,
    );
    // Halfway, the second card is still 170 px tall. That is not its size.
    page.layoutCard(1, { height: 170 });
    page.scroll(380, VIEWPORT + 2000);
    expect(page.featured()).toBe(2);
    // Once it is still, the browser's size counts.
    page.props(1).move?.done();
    page.layoutCard(1, { height: 170 });
    page.scroll(380, VIEWPORT + 2000);
    expect(page.featured()).toBe(1);
    page.unmount();
  });
});
