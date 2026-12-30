// @vitest-environment happy-dom
import { act } from "react";
import type { LayoutChangeEvent } from "react-native";
import { describe, expect, it } from "vitest";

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
  return {
    featured: () => hook.featured,
    grow: (content: number) =>
      act(() => hook.scrollProps.onContentSizeChange(WIDTH, content)),
    scroll: (y: number, content: number) =>
      act(() =>
        hook.scrollProps.onScroll({
          nativeEvent: {
            contentOffset: { x: 0, y },
            contentSize: { width: WIDTH, height: content },
            layoutMeasurement: { width: WIDTH, height: VIEWPORT },
          },
        } as Parameters<typeof hook.scrollProps.onScroll>[0]),
      ),
    show: (next: string[]) => handle.rerender(<Probe shown={next} />),
    unmount: () => handle.unmount(),
  };
}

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
});
