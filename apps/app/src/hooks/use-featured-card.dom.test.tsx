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

function setup(ids: string[]) {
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
  const layCards = (count: number) =>
    act(() => {
      for (let index = 0; index < count; index += 1) {
        const large = index === hook.featured;
        hook
          .cardProps(index)
          .onLayout(box(36 + index * 112, large ? 358 : 342, 100));
      }
    });
  act(() => {
    hook.listProps.onLayout(box(300, WIDTH, 1000));
    hook.scrollProps.onLayout(box(0, WIDTH, VIEWPORT));
  });
  layCards(ids.length);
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
    minHeight: () => hook.scrollProps.contentContainerStyle.minHeight,
    grow: (content: number) => {
      column = content;
      act(() => hook.scrollProps.onContentSizeChange(WIDTH, content));
    },
    resize: (width: number) =>
      act(() => hook.scrollProps.onLayout(box(0, width, VIEWPORT))),
    layoutCards: (count: number) => layCards(count),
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
    focus: async (index: number) => {
      const card = {
        scrollIntoView: vi.fn(),
      } as unknown as HTMLElement;
      const target = {
        matches: (selector: string) => selector === ":focus-visible",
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
    page.show(["b", "c"]);
    expect(page.featured()).toBe(0);
    page.layoutCards(2);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("retries a disjoint list after its compact rows measure without another scroll", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(40, 1372, 1372, 1300);
    expect(page.featured()).toBe(1);
    page.show(["x", "y"]);
    // The old, nonempty height map must not select against the new IDs.
    expect(page.featured()).toBe(0);
    page.layoutCards(2);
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
});
