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
import type { Drawn } from "@/lib/card-movement";
import type { CardMove } from "@/hooks/use-card-movement";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

/** Px the visitor scrolls on before a card opened by keyboard is let go. */
const RELEASE = 96;

/** Part of the scroll range that can hold a card, however short the page. */
const RELEASE_SHARE = 1 / 4;

/**
 * Why the featured card changed. One the visitor makes by scrolling
 * moves (issue #284). The rest change at once: the keyboard needs the final
 * size to scroll to, a mouse points on pages that fit and must not start to
 * scroll halfway, and another list or width is a new page.
 */
type Cause = "scroll" | "layout";

/** A movement asked of one card of one list. */
type Offer = CardMove & { key: string };

/** Only a browser can move a card. */
const CAN_MOVE = Platform.OS === "web";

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
 *
 * A change made by scrolling asks the two cards to move from one
 * layout to the other (issue #284, use-card-movement.ts). The rest change at
 * once. A card in movement reports no size, so the choice only ever sees
 * settled sizes.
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
   *
   * All of them are in whole px, as the browser reports a card in a layout
   * event, and so is the width they are kept for. A rect can be a fraction of
   * a pixel: a size of that kind makes every other one look out of date here,
   * and the cards that were not reported again are never known again.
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
  /**
   * Cards still moving, by place, with the height each settles at. A size
   * drawn halfway does not count, and the column is read as if they stood
   * still, so neither can move a border under the visitor.
   */
  const moving = useRef(
    new Map<string, { node: HTMLElement; height: number }>(),
  );
  /** How each card is drawn now, by index. A card tells it after every commit. */
  const readers = useRef<Record<number, () => Drawn | null>>({});
  /** The movements asked of the cards, by index, until each one is still. */
  const [moves, setMoves] = useState<Record<number, Offer>>({});
  /** Ends every movement at once: each card shows where React put it. */
  const endMoves = () =>
    setMoves((now) => (Object.keys(now).length === 0 ? now : {}));
  /** Width of the scroll box as last reported; another one ends a movement. */
  const [width, setWidth] = useState(0);
  /** Reduced motion as last drawn; the handlers read it between renders. */
  const lessMotion = useRef(false);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    lessMotion.current = reduced;
  }, [reduced]);
  // Dropped here like the choice: one asked of another list, and not drawn
  // yet, would play when that list comes back. Reduced motion ends them all.
  const asks = Object.values(moves);
  if (asks.length > 0 && (reduced || asks.some((ask) => ask.key !== key))) {
    setMoves({});
  }

  /** Height of the column with every card at the size it settles at. */
  const columnHeight = () => {
    let height = column.current?.getBoundingClientRect().height ?? 0;
    for (const { node, height: settles } of moving.current.values()) {
      height += settles - node.getBoundingClientRect().height;
    }
    // The rects are fractions of a pixel and a settled size is whole px, so
    // the sum can be half a pixel short for each moving card: two at a slow
    // switch, more when switches follow each other fast. Rounding it up gives
    // back at most one pixel of that.
    return moving.current.size > 0 ? Math.ceil(height) : height;
  };

  /**
   * Keeps the compact height of a card, right for one width of the cards.
   * `large` is the place that is large now: a card reports its height when
   * it is still, or with the size it settles at when it starts to move.
   */
  function compactSize(
    id: string,
    own: number,
    height: number,
    large: string | undefined,
  ) {
    if (id === large) return;
    // All compact cards share one width, and another one wraps their texts.
    if (own !== compact.current.width) {
      compact.current = { width: own, heights: new Map() };
      estimate.current = null;
    }
    compact.current.heights.set(id, height);
  }

  function feature(index: number, cause: Cause = "layout") {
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
    // The movements asked for so far belong to the choice before this one.
    if (cause === "layout" || !CAN_MOVE || lessMotion.current) {
      endMoves();
      return;
    }
    // Every card starts from what is drawn now, halfway or not. A third card
    // that is still closing starts again with the two of this switch: on a
    // clock of its own the room of the three together would not stay the same.
    // The card to close is the large one on the screen: two switches can come
    // before one drawing, and the choice between them was never drawn.
    const cards = new Set([
      ...[...moving.current.keys()].map((id) => shown.indexOf(id)),
      large === undefined ? -1 : shown.indexOf(large),
      index,
    ]);
    cards.delete(-1);
    const drawnNow = [...cards].map(
      (at) => [at, readers.current[at]?.() ?? null] as const,
    );
    const offered = shown[index];
    /** One card's part of the movement, from where it is drawn. */
    const offer = (at: number, first: Drawn): Offer => {
      const id = shown[at] ?? "";
      const move: Offer = {
        key: list,
        first,
        settled: (node, own, height) => {
          moving.current.set(id, { node, height });
          // This runs in a layout effect of a card, before the page has
          // noted its new large card, so it is named here.
          compactSize(id, own, height, offered);
        },
        done: () => {
          moving.current.delete(id);
          setMoves((now) => {
            if (now[at] !== move) return now;
            const rest = { ...now };
            delete rest[at];
            return rest;
          });
        },
      };
      return move;
    };
    const next: Record<number, Offer> = {};
    for (const [at, first] of drawnNow) {
      // One card that cannot be read makes the whole switch instant.
      if (!first) {
        endMoves();
        return;
      }
      next[at] = offer(at, first);
    }
    setMoves(next);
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
  function choose(cause: Cause = "layout") {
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
    const index = pickFeatured({ tops, scrollY: y, viewport, range, current });
    // Where the cards have less room to take turns than on a touchscreen, one
    // movement would run into the next, and cards that move under a resting
    // mouse would change what it points at. There the change stays instant.
    const hasRoom = range >= leastRange(drawn.current.ids.length) - 1;
    feature(index, hasRoom ? cause : "layout");
  }

  function measured(next: Partial<Metrics>, cause: Cause = "layout") {
    metrics.current = { ...metrics.current, ...next };
    const { y, viewport, width, content } = metrics.current;
    if (viewport === 0 || content === 0) return;
    const seen = smallest.current;
    const same = y > 0 && seen.viewport === viewport && seen.width === width;
    const range = Math.min(same ? seen.range : Infinity, content - viewport);
    smallest.current = { viewport, width, range };
    choose(cause);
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
    if (id === drawn.current.ids[0]) firstCardTop.current = y;
    // A card in movement reports how far it is, not how big it is.
    if (moving.current.has(id)) return;
    compactSize(id, width, height, drawn.current.large);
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
    // One frame from now the page scrolls to the card at the size it settles
    // at. So every movement ends first, also when the focus keeps the same
    // card and the choice below changes nothing.
    endMoves();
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
        measured(
          {
            y: nativeEvent.contentOffset.y,
            viewport: nativeEvent.layoutMeasurement.height,
            content: nativeEvent.contentSize.height,
          },
          "scroll",
        );
      },
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        const { width, height } = nativeEvent.layout;
        if (width === 0) return;
        setTouchViewport(hasTouch() ? height : undefined);
        // Another width gives the texts, and so the page, another height.
        if (width !== metrics.current.width) {
          setChoice((was) => ({ ...was, height: 0 }));
          setWidth(width);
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
    cardProps: (index: number) => {
      const asked = moves[index];
      return {
        large: index === featured,
        /** Set while the card is to move to the layout it was just given. */
        move: asked?.key === key ? asked : undefined,
        width,
        register: (read: () => Drawn | null) =>
          void (readers.current[index] = read),
        onLayout: (event: LayoutChangeEvent) =>
          onCardLayout(ids[index] ?? "", event),
        onFocus: (event: FocusEvent) => onCardFocus(index, event),
        onPointerEnter: (event: PointerEvent) =>
          onCardPointerEnter(index, event),
      };
    },
  };
}
