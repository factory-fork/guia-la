import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Platform,
  type FocusEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type PointerEvent,
  type ScrollViewInstance,
  type ViewStyle,
} from "react-native";

import {
  compactTops,
  neededRange,
  pickFeatured,
  stepFeatured,
} from "@/lib/featured-card";

/** Px the visitor scrolls on before a card opened by keyboard is let go. */
const RELEASE = 96;

/** Part of the scroll range that can hold a card, however short the page. */
const RELEASE_SHARE = 1 / 4;

/** Ms without a scroll event after which the page counts as still. */
const STILL = 150;

/** The scroll container as last reported; `content` is the drawn height. */
type Metrics = { y: number; viewport: number; width: number; content: number };

/** A card kept open by keyboard focus or, on a page that fits, the mouse. */
type Hold = { y: number | undefined; source: "keyboard" | "mouse" };

/** Off, so the browser does not move the page a second time at a switch. */
const NO_ANCHOR =
  Platform.OS === "web"
    ? ({ overflowAnchor: "none" } as unknown as ViewStyle)
    : undefined;

/** A finger can only scroll, where a mouse can also point at a card. */
const hasTouch = () =>
  Platform.OS !== "web" || window.matchMedia("(any-pointer: coarse)").matches;

const headingOf = (link: Element | undefined) =>
  link?.querySelector<HTMLElement>('[role="heading"]') ?? null;

/** How far the name is below the top of its card. */
function nameDepth(link: Element | undefined): number | undefined {
  const heading = headingOf(link);
  const card = link?.parentElement;
  if (!heading || !card) return undefined;
  return heading.getBoundingClientRect().top - card.getBoundingClientRect().top;
}

/**
 * Which place of the list is large (issue #259): the first one, then the one
 * the visitor scrolls to, points at or reaches by keyboard. Measures the page
 * for `pickFeatured`; see docs/features/feature-on-scroll/plan.md.
 */
export function useFeaturedCard(ids: readonly string[], gap: number) {
  const key = ids.join("\n");
  // A choice counts only for the list it was made in: another starts at 0.
  const [choice, setChoice] = useState({ key, index: 0 });
  // It is dropped while drawing, or going back to a list would revive it.
  if (choice.key !== key) setChoice({ key, index: 0 });
  const featured = choice.key === key ? choice.index : 0;

  const scroller = useRef<ScrollViewInstance>(null);
  /** The last choice asked for; it may not be drawn yet. */
  const latest = useRef(0);
  /**
   * The link of the card about to open and where its name is in the scrolled
   * page, so the name can be held still once the switch is drawn.
   */
  const anchor = useRef<{ link: Element; top: number } | null>(null);
  /**
   * Px the content is drawn away from its scroll offset to hold a name still.
   * Writing the offset itself would stop a finger's momentum on iOS, so that
   * waits until the page is still (`settle`).
   */
  const shift = useRef(0);
  /** Scroll offset of the last switch, see `stepFeatured`. */
  const switchedAt = useRef(0);
  const touching = useRef(false);
  const stillTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The large card on the page now, so a large height is never saved. */
  const drawnId = useRef(ids[0]);
  const metrics = useRef<Metrics>({ y: 0, viewport: 0, width: 0, content: 0 });
  const listTop = useRef(0);
  const firstCardTop = useRef(0);
  const compact = useRef({ width: 0, heights: new Map<string, number>() });
  /**
   * The smallest range seen at this viewport size since the page was at its
   * top. The drawn one changes a little at every switch and would flip cards
   * at the end of the page. At the top the first card is featured whatever
   * the range is, so there it follows a page that grows while it loads.
   */
  const smallest = useRef({ viewport: 0, width: 0, range: Infinity });
  /** Opened by keyboard or mouse. `y` is unset until its focus has scrolled. */
  const held = useRef<Hold | null>(null);
  /**
   * Extra height after a list too short to give every card its turn. A list
   * that fits the viewport gets it only for touch: a mouse points at its
   * cards. Zero until the page is measured, as in the exported page.
   */
  const [pad, setPad] = useState(0);
  const drawnPad = useRef(0);
  /**
   * Web only: px kept in reserve above the content. Holding a name while
   * scrolling up moves the shift negative by up to `lift` at every switch,
   * so without a reserve the browser's own offset reaches 0 while the
   * reader is still far from the top: the scroll ends there, the shift is
   * folded in, and Home, a smooth scroll or a flick up stop short. With at
   * least one `lift` per card in reserve, the native offset is still
   * positive at the visual top, so one continuous ascent reaches it. The
   * reserve is invisible at rest: the page starts (and is clamped) at
   * offset `reserve`, where the first card sits as it does with no reserve.
   * Zero on native apps, where names are not held, and until measured.
   */
  const [reserveState, setReserveState] = useState({ key, value: 0 });
  if (reserveState.key !== key) setReserveState({ key, value: 0 });
  const reserve = reserveState.key === key ? reserveState.value : 0;
  const drawnReserve = useRef(0);
  /** The largest name lift seen for this list; the reserve is sized by it. */
  const maxLift = useRef(0);

  const nodeOf = () => scroller.current as unknown as HTMLElement | null;

  /** Scroll offset in page terms: native, less the held shift and reserve. */
  const logicalOf = (nativeY: number) =>
    nativeY - shift.current - drawnReserve.current;

  /** The links of the cards in order; none on a phone app. */
  function linksOf(): Element[] {
    if (Platform.OS !== "web") return [];
    const found = nodeOf()?.querySelectorAll?.('[data-testid^="place-"]');
    return found ? Array.from(found) : [];
  }

  function draw(px: number) {
    shift.current = px;
    const content = nodeOf()?.firstElementChild as HTMLElement | null;
    if (content) {
      content.style.transform = px === 0 ? "" : `translateY(${px}px)`;
    }
  }

  /** Moves the shift into the scroll offset; nothing moves on the screen. */
  function settle() {
    clearTimeout(stillTimer.current);
    const node = nodeOf();
    if (!node || shift.current === 0) return;
    const y = Math.max(0, logicalOf(node.scrollTop));
    draw(0);
    node.scrollTop = y + drawnReserve.current;
    metrics.current.y = y;
  }

  function settleWhenStill() {
    clearTimeout(stillTimer.current);
    if (shift.current === 0 || touching.current) return;
    stillTimer.current = setTimeout(settle, STILL);
  }

  /** Px a name moves down inside its card when the card opens. */
  function liftOf(links: Element[]): number {
    const open = nameDepth(links[latest.current]);
    const closed = nameDepth(links[latest.current === 0 ? 1 : 0]);
    if (open === undefined || closed === undefined) return 0;
    return Math.max(0, open - closed);
  }

  function feature(index: number) {
    if (index === latest.current) return;
    const link = linksOf()[index];
    const heading = headingOf(link);
    // At the very top the page itself is what stays in place.
    const atTop = index === 0 && logicalOf(nodeOf()?.scrollTop ?? 0) <= 0;
    anchor.current =
      link && heading && !atTop
        ? {
            link,
            top:
              heading.getBoundingClientRect().top + (nodeOf()?.scrollTop ?? 0),
          }
        : null;
    latest.current = index;
    setChoice({ key, index });
  }

  /** `anew` ignores the switches so far: another list, or a hold let go. */
  function choose(range: number, anew = false) {
    const { y, viewport, content } = metrics.current;
    const { heights } = compact.current;
    // Until a switch is drawn, the offset it leads to is not known.
    if (viewport === 0 || heights.size === 0 || anchor.current) return;
    if (held.current) {
      const from = held.current.y;
      if (from === undefined) return;
      const span = Math.max(0, range);
      const atEdge = y !== from && (y <= 0 || y >= span);
      const release = Math.min(RELEASE, span * RELEASE_SHARE);
      if (!atEdge && Math.abs(y - from) <= release) return;
      held.current = null;
      anew = true;
    }
    const tops = compactTops({
      firstTop: listTop.current + firstCardTop.current - drawnReserve.current,
      heights: ids.map((id) => heights.get(id)),
      gap,
    });
    const at = { tops, scrollY: y, viewport, range, current: latest.current };
    const next = anew
      ? { index: pickFeatured(at), from: y }
      : stepFeatured({
          ...at,
          room: content - viewport,
          lift: liftOf(linksOf()),
          from: switchedAt.current,
        });
    switchedAt.current = next.from;
    feature(next.index);
  }

  function measured(next: Partial<Metrics>) {
    metrics.current = { ...metrics.current, ...next };
    const { y, viewport, width, content } = metrics.current;
    if (viewport === 0 || content === 0) return;
    const seen = smallest.current;
    const same = y > 0 && seen.viewport === viewport && seen.width === width;
    // Never less of it while the visitor is on the way: the end would move.
    const bare = content - drawnPad.current - drawnReserve.current - viewport;
    const lift = liftOf(linksOf());
    if (Platform.OS === "web" && lift > maxLift.current) {
      maxLift.current = lift;
      setReserveState({ key, value: lift * ids.length });
    }
    const wanted =
      bare > 1 || hasTouch()
        ? Math.max(0, neededRange(ids.length, lift) - bare)
        : 0;
    // A card opened by pointing may make the page scroll a little; that is
    // no reason to make it scroll more under the mouse.
    const pointed = held.current?.source === "mouse";
    const changed = same ? wanted > pad + 1 : Math.abs(wanted - pad) > 1;
    if (changed && !pointed) setPad(wanted);
    const range = Math.min(same ? seen.range : Infinity, content - viewport);
    smallest.current = { viewport, width, range };
    choose(range);
  }

  useLayoutEffect(() => {
    const before = anchor.current;
    anchor.current = null;
    if (drawnReserve.current !== reserve) {
      const node = nodeOf();
      if (node) node.scrollTop += reserve - drawnReserve.current;
      drawnReserve.current = reserve;
    }
    drawnId.current = ids[featured];
    if (drawnPad.current !== pad) {
      drawnPad.current = pad;
      // The range seen so far is that of the page without this room.
      smallest.current = { viewport: 0, width: 0, range: Infinity };
    }
    const heading = headingOf(before?.link);
    const node = nodeOf();
    if (!before || !heading || !node) return;
    // Before anything is painted, so the name never leaves its place.
    const moved =
      heading.getBoundingClientRect().top + node.scrollTop - before.top;
    // Only as far as the page scrolls: past that the hold could not stay.
    const content = node.firstElementChild as HTMLElement | null;
    const room = Math.max(0, (content?.offsetHeight ?? 0) - node.clientHeight);
    const y = logicalOf(node.scrollTop);
    const target = Math.min(Math.max(y + moved, 0), room);
    if (moved === 0 || target === y) return;
    draw(node.scrollTop - target);
    metrics.current.y = target;
    switchedAt.current += target - y;
    if (held.current?.y !== undefined) held.current.y += target - y;
    settleWhenStill();
  });

  useLayoutEffect(() => {
    settle();
    latest.current = 0;
    held.current = null;
    anchor.current = null;
    smallest.current = { viewport: 0, width: 0, range: Infinity };
    maxLift.current = 0;
    drawnReserve.current = 0;
    // The page may still be scrolled, and no event tells so when the new list
    // is as tall as the old one. If it is not, its size is reported next; so
    // the old range is used here but not remembered.
    choose(metrics.current.content - metrics.current.viewport, true);
    // Only another list starts over; the rest is read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const node = nodeOf();
    if (Platform.OS !== "web" || !node?.addEventListener) return;
    const onTouch = (event: TouchEvent) => {
      touching.current = event.touches.length > 0;
      settleWhenStill();
      if (event.type !== "touchstart") return;
      // A switch can take the touched text off the page, and the end of the
      // touch is then told to that text alone.
      event.target?.addEventListener("touchend", onTouch as EventListener);
      event.target?.addEventListener("touchcancel", onTouch as EventListener);
    };
    node.addEventListener("touchstart", onTouch, { passive: true });
    return () => {
      clearTimeout(stillTimer.current);
      node.removeEventListener("touchstart", onTouch);
    };
    // The handlers read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onCardLayout(id: string, { nativeEvent }: LayoutChangeEvent) {
    const { y, width, height } = nativeEvent.layout;
    // A screen behind another one can be measured as nothing.
    if (width === 0) return;
    if (id === ids[0]) firstCardTop.current = y;
    if (id === drawnId.current) return;
    if (compact.current.width !== width) {
      compact.current = { width, heights: new Map() };
    }
    compact.current.heights.set(id, height);
  }

  function onCardFocus(index: number, event: FocusEvent) {
    if (Platform.OS !== "web") return;
    // Focus from a press must not move the card before the release.
    const target = event.target as unknown as HTMLElement;
    if (!target.matches(":focus-visible")) return;
    const card = event.currentTarget as unknown as HTMLElement;
    const hold: Hold = { y: undefined, source: "keyboard" };
    held.current = hold;
    feature(index);
    // By the next frame the card is open and the browser has scrolled to it.
    requestAnimationFrame(() => {
      const node = nodeOf();
      if (held.current !== hold || !node) return;
      settle();
      card.scrollIntoView({ block: "nearest" });
      hold.y = logicalOf(node.scrollTop);
    });
  }

  function onCardPointerEnter(index: number, event: PointerEvent) {
    const { y, viewport, content } = metrics.current;
    if (event.nativeEvent.pointerType !== "mouse") return;
    const fromMouse = held.current?.source === "mouse";
    if (content === 0 || (content > viewport && !fromMouse)) return;
    held.current = { y, source: "mouse" };
    feature(index);
  }

  return {
    featured,
    scrollProps: {
      ref: scroller,
      style: NO_ANCHOR,
      contentContainerStyle: { paddingTop: reserve, paddingBottom: pad },
      // Without it react-native-web reports only the start and the end.
      scrollEventThrottle: 16,
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        // The reserve is not part of the page: keep native scrolling from
        // exposing it above the visual top, including during an ascent.
        const floor = drawnReserve.current + shift.current;
        if (Platform.OS === "web" && nativeEvent.contentOffset.y < floor) {
          const node = nodeOf();
          if (node) node.scrollTop = Math.max(0, floor);
        }
        const content = nodeOf()?.firstElementChild as HTMLElement | null;
        measured({
          y: logicalOf(nativeEvent.contentOffset.y),
          viewport: nativeEvent.layoutMeasurement.height,
          width: nativeEvent.layoutMeasurement.width,
          // The scroll height would count the shift.
          content:
            shift.current !== 0 && content
              ? content.offsetHeight - drawnReserve.current
              : nativeEvent.contentSize.height - drawnReserve.current,
        });
        settleWhenStill();
      },
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        const { width, height } = nativeEvent.layout;
        if (width > 0) measured({ viewport: height, width });
      },
      onContentSizeChange: (width: number, height: number) => {
        if (width > 0) measured({ content: height - drawnReserve.current });
      },
    },
    listProps: {
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        if (nativeEvent.layout.width > 0) {
          listTop.current = nativeEvent.layout.y;
        }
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
