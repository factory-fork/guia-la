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
  return {
    featured: () => hook.featured,
    pad: () =>
      (hook.scrollProps.contentContainerStyle as { paddingBottom: number })
        .paddingBottom,
    grow: (content: number) =>
      act(() => hook.scrollProps.onContentSizeChange(WIDTH, content)),
    scroll: (y: number, content: number) => {
      scroller.scrollTop = y;
      return act(() =>
        hook.scrollProps.onScroll({
          nativeEvent: {
            contentOffset: { x: 0, y },
            contentSize: { width: WIDTH, height: content },
            layoutMeasurement: { width: WIDTH, height: VIEWPORT },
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

  it("chooses again for another list while the page stays scrolled", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 400);
    page.scroll(400, VIEWPORT + 400);
    expect(page.featured()).toBe(2);
    page.show(["b", "c"]);
    expect(page.featured()).toBe(1);
    page.unmount();
  });

  it("resets the keyed choice when a list changes away and back", () => {
    const page = setup(["a", "b", "c"]);
    page.scroll(0, VIEWPORT + 400);
    page.scroll(400, VIEWPORT + 400);
    expect(page.featured()).toBe(2);
    // A short list that selects its first card, then the first list again
    // at the top: picking zero was skipped as "already there", which revived
    // the old choice while the ref said zero.
    page.show(["x"]);
    expect(page.featured()).toBe(0);
    page.scroll(0, VIEWPORT + 400);
    page.show(["a", "b", "c"]);
    expect(page.featured()).toBe(0);
    page.unmount();
  });

  it("makes a list that fits scroll on a touchscreen, and only there", () => {
    const pads = [true, false].map((matches) => {
      const media = vi
        .spyOn(window, "matchMedia")
        .mockReturnValue({ matches } as MediaQueryList);
      const page = setup(["a", "b"]);
      expect(page.pad()).toBe(0);
      page.grow(VIEWPORT);
      const pad = page.pad();
      page.grow(VIEWPORT + pad + 400);
      expect(page.pad()).toBe(0);
      page.unmount();
      media.mockRestore();
      return pad;
    });
    // 32 px for each card and the 8 px before the end.
    expect(pads).toEqual([72, 0]);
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
