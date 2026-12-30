import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Platform,
  type FocusEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type PointerEvent,
  type ScrollViewInstance,
  type ViewInstance,
  type ViewStyle,
} from "react-native";

import {
  compactTops,
  largestKnown,
  leastRange,
  pickFeatured,
} from "@/lib/featured-card";

/** Px the visitor scrolls on before a card opened by keyboard is let go. */
const RELEASE = 96;

/** Part of the scroll range that can hold a card, however short the page. */
const RELEASE_SHARE = 1 / 4;

/** The scroll container as last reported; `content` is the drawn height. */
type Metrics = { y: number; viewport: number; width: number; content: number };

/** Kept open by keyboard focus or, on a page that hardly scrolls, the mouse. */
type Hold = { y: number | undefined };

/** Off, so the browser does not move the page a second time at a switch. */
const NO_ANCHOR =
  Platform.OS === "web"
    ? ({ overflowAnchor: "none" } as unknown as ViewStyle)
    : undefined;

/** A finger can only scroll, where a mouse can also point at a card. */
const hasTouch = () =>
  Platform.OS !== "web" || window.matchMedia("(any-pointer: coarse)").matches;

/**
 * Which place of the list is large (issue #259): the first one, then the one
 * the visitor scrolls to, points at or reaches by keyboard. Measures the page
 * for `pickFeatured`; see docs/features/feature-on-scroll/plan.md.
 */
export function useFeaturedCard(ids: readonly string[], gap: number) {
  const key = ids.join("\n");
  // A choice counts only for the list it was made in: another starts at 0.
  // `height` is the tallest the page was at a switch. It stays that tall, with
  // plain room at its end, or a card that grows less than the one before it
  // would shorten the page and move the visitor back.
  const start = { key, index: 0, height: 0 };
  const [choice, setChoice] = useState(start);
  // It is dropped here, or going back to the first list would revive it.
  if (choice.key !== key) setChoice(start);
  const { index: featured, height: tallest } =
    choice.key === key ? choice : start;
  /**
   * Height of a touchscreen's viewport. The page is made a little taller than
   * that, so a list that fits still scrolls and each card gets its turn.
   * Unset until the page is measured, as in the exported page.
   */
  const [touchViewport, setTouchViewport] = useState<number>();

  const scroller = useRef<ScrollViewInstance>(null);
  /** All that the page shows, without the room at its end. */
  const column = useRef<ViewInstance>(null);
  /** Height of the column with the first card large, at the last switch. */
  const firstHeight = useRef(0);
  /** The last choice asked for; it may not be drawn yet. */
  const latest = useRef(0);
  /**
   * The list on the page now and its large card. A size can be reported to the
   * handler of an earlier render, so what is chosen is read from here.
   */
  const drawn = useRef({ key, ids, large: ids[0] });
  const metrics = useRef<Metrics>({ y: 0, viewport: 0, width: 0, content: 0 });
  // The last ones reported. The browser reports a place only with a new size,
  // so another list keeps them.
  const listTop = useRef(0);
  const firstCardTop = useRef(0);
  /**
   * Compact heights by place, right for one width of the cards. They outlive a
   * list: a card that stays keeps its size and is not reported again.
   */
  const compact = useRef({ width: 0, heights: new Map<string, number>() });
  /**
   * Stands in for the height of the card that was large before it was ever
   * measured compact. It stays until the list or the width of the cards
   * changes: the real height would move the borders under the visitor.
   */
  const estimate = useRef<{ id: string | undefined; height: number }>(null);
  /**
   * The smallest range seen at this viewport size since the page was at its
   * top. The drawn one grows a little when a card opens that is taller than
   * those before it, and would flip cards at the end of the page. At the top
   * the first card is featured whatever the range is, so there it follows a
   * page that grows while it loads.
   */
  const smallest = useRef({ viewport: 0, width: 0, range: Infinity });
  /** Opened by keyboard or mouse. `y` is unset until its focus has scrolled. */
  const held = useRef<Hold | null>(null);
  /** The last input was a press, not a key. */
  const pressed = useRef(false);

  const columnHeight = () =>
    column.current?.getBoundingClientRect().height ?? 0;

  function feature(index: number) {
    if (index === latest.current) return;
    latest.current = index;
    const height = columnHeight();
    const { key: list, ids: shown, large } = drawn.current;
    if (large === shown[0]) firstHeight.current = height;
    setChoice((was) => ({
      key: list,
      index,
      height: Math.max(was.height, height),
    }));
  }

  /** Tops of the cards as if all were compact, once all others are measured. */
  function topsNow(): number[] | undefined {
    const { ids: shown, large } = drawn.current;
    const heights = shown.map((id) =>
      id === estimate.current?.id
        ? estimate.current.height
        : compact.current.heights.get(id),
    );
    if (shown.some((id, k) => id !== large && heights[k] === undefined)) return;
    if (heights.includes(undefined)) {
      estimate.current = { id: large, height: largestKnown(heights) };
    }
    const firstTop = listTop.current + firstCardTop.current;
    return compactTops({ firstTop, heights, gap });
  }

  /** Safe to call at any time: the same sizes and offset give the same card. */
  function choose() {
    const { y, viewport, content } = metrics.current;
    if (viewport === 0 || content === 0) return;
    const tops = topsNow();
    if (!tops) return;
    const range = Math.min(smallest.current.range, content - viewport);
    if (held.current) {
      const from = held.current.y;
      if (from === undefined) return;
      const span = Math.max(0, range);
      const atEdge = y !== from && (y <= 0 || y >= span);
      const release = Math.min(RELEASE, span * RELEASE_SHARE);
      if (!atEdge && Math.abs(y - from) <= release) return;
      held.current = null;
    }
    const current = latest.current;
    feature(pickFeatured({ tops, scrollY: y, viewport, range, current }));
  }

  function measured(next: Partial<Metrics>) {
    metrics.current = { ...metrics.current, ...next };
    const { y, viewport, width, content } = metrics.current;
    if (viewport === 0 || content === 0) return;
    const seen = smallest.current;
    const same = y > 0 && seen.viewport === viewport && seen.width === width;
    const range = Math.min(same ? seen.range : Infinity, content - viewport);
    smallest.current = { viewport, width, range };
    choose();
  }

  useLayoutEffect(() => {
    drawn.current = { key, ids, large: ids[featured] };
  });

  useLayoutEffect(() => {
    latest.current = 0;
    held.current = null;
    estimate.current = null;
    smallest.current = { viewport: 0, width: 0, range: Infinity };
    // The page may still be scrolled, and no event tells so when the new list
    // is as tall as the old one and all its cards are known. If it is not,
    // sizes are reported next; so the old range is used but not remembered.
    choose();
    // Only another list starts over; the rest is read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = () => void (pressed.current = false);
    const onPress = () => void (pressed.current = true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, []);

  function onCardLayout(id: string, { nativeEvent }: LayoutChangeEvent) {
    const { y, width, height } = nativeEvent.layout;
    // A screen behind another one can be measured as nothing.
    if (width === 0) return;
    const { ids: shown, large } = drawn.current;
    if (id === shown[0]) firstCardTop.current = y;
    if (id !== large) {
      // All compact cards share one width, and another one wraps their texts.
      if (width !== compact.current.width) {
        compact.current = { width, heights: new Map() };
        estimate.current = null;
      }
      compact.current.heights.set(id, height);
    }
    choose();
  }

  function onCardFocus(index: number, event: FocusEvent) {
    if (Platform.OS !== "web") return;
    // Focus from a press must not move the card before the release.
    const target = event.target as unknown as HTMLElement;
    let keyboardFocus = !pressed.current;
    try {
      keyboardFocus = target.matches(":focus-visible");
    } catch {
      // Older browsers do not know :focus-visible: the last input decides.
    }
    if (!keyboardFocus) return;
    const card = event.currentTarget as unknown as HTMLElement;
    const hold: Hold = { y: undefined };
    held.current = hold;
    feature(index);
    // By the next frame the card is open and the browser has scrolled to it.
    requestAnimationFrame(() => {
      const node = scroller.current as unknown as HTMLElement | null;
      if (held.current !== hold || !node) return;
      card.scrollIntoView({ block: "nearest" });
      hold.y = node.scrollTop;
    });
  }

  function onCardPointerEnter(index: number, event: PointerEvent) {
    const { y, viewport, content } = metrics.current;
    if (event.nativeEvent.pointerType !== "mouse") return;
    // With touch the page always scrolls far enough.
    if (content === 0 || touchViewport) return;
    // Where the cards can take turns, they also pass under a resting mouse. The
    // first card decides, so a taller one opened by pointing changes nothing.
    const isFirst = drawn.current.large === ids[0];
    const height = isFirst ? columnHeight() : firstHeight.current;
    if (height - viewport >= ids.length) return;
    held.current = { y };
    feature(index);
  }

  return {
    featured,
    scrollProps: {
      ref: scroller,
      style: NO_ANCHOR,
      contentContainerStyle: {
        minHeight:
          Math.max(
            tallest,
            touchViewport ? touchViewport + leastRange(ids.length) : 0,
          ) || undefined,
      },
      // Without it react-native-web reports only the start and the end.
      scrollEventThrottle: 16,
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        measured({
          y: nativeEvent.contentOffset.y,
          viewport: nativeEvent.layoutMeasurement.height,
          content: nativeEvent.contentSize.height,
        });
      },
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        const { width, height } = nativeEvent.layout;
        if (width === 0) return;
        setTouchViewport(hasTouch() ? height : undefined);
        // Another width gives the texts, and so the page, another height.
        if (width !== metrics.current.width) {
          setChoice((was) => ({ ...was, height: 0 }));
        }
        measured({ viewport: height, width });
      },
      onContentSizeChange: (width: number, height: number) => {
        if (width > 0) measured({ content: height });
      },
    },
    columnRef: column,
    listProps: {
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        if (nativeEvent.layout.width === 0) return;
        listTop.current = nativeEvent.layout.y;
        choose();
      },
    },
    cardProps: (index: number) => ({
      large: index === featured,
      onLayout: (event: LayoutChangeEvent) =>
        onCardLayout(ids[index] ?? "", event),
      onFocus: (event: FocusEvent) => onCardFocus(index, event),
      onPointerEnter: (event: PointerEvent) => onCardPointerEnter(index, event),
    }),
  };
}
