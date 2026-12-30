/**
 * Featured-card selection for the places list (issue #259): which one place
 * is large at this scroll offset.
 *
 * Pure functions over compact positions and scroll metrics: no React, no DOM,
 * and no drawn card position, so a switch can never cause another switch. See
 * docs/features/feature-on-scroll/plan.md for the position guarantee.
 */

/** The reading position, as a share of the viewport's height. */
const READING_LINE = 0.25;
/** The last card is featured this many px before the end of the page. */
const END_MARGIN = 8;
/** Most px of scroll kept for each card when the page ends too early. */
const MAX_STEP = 64;
/** Most px to scroll back above a border before the card closes again. */
const HYSTERESIS = 16;
/** Least px of scroll for each card on a page made longer for them. */
const LEAST_STEP = 32;

export type CompactTopsInput = {
  /** Top of the first card, in px from the top of the page. */
  firstTop: number;
  /** Compact height of every card; undefined while it was never measured. */
  heights: readonly (number | undefined)[];
  gap: number;
};

export type PickFeaturedInput = {
  /** Top of every card as if all were compact, from `compactTops`. */
  tops: readonly number[];
  scrollY: number;
  viewport: number;
  /**
   * How far the page scrolls. It must not change with the featured card:
   * the borders near the end follow it, so a range read from the drawn page
   * could undo the switch that changed it.
   */
  range: number;
  /** The card that is featured now. */
  current: number;
};

/**
 * Tops of the cards as if all were compact. An unknown height counts as the
 * largest known one, so learning it only lowers the tops after it and never
 * hands the choice back to an earlier card.
 */
export function compactTops({
  firstTop,
  heights,
  gap,
}: CompactTopsInput): number[] {
  const largest = Math.max(0, ...heights.map((height) => height ?? 0));
  let top = firstTop;
  return heights.map((height) => {
    const own = top;
    top += (height ?? largest) + gap;
    return own;
  });
}

/**
 * Scroll offset from which each card is featured: where its compact top meets
 * the reading line, or earlier when the page ends before that. Rising and
 * reachable, so every card gets its turn however short the scroll is.
 */
function bordersOf({
  tops,
  viewport,
  range,
}: Pick<PickFeaturedInput, "tops" | "viewport" | "range">): number[] {
  const last = tops.length - 1;
  const line = Math.min(READING_LINE * viewport, tops[0] ?? 0);
  const end = range - Math.min(END_MARGIN, range / 4);
  const step = Math.min(MAX_STEP, end / last);
  return tops.map((top, k) => Math.min(top - line, end - (last - k) * step));
}

/**
 * Index of the card to feature at this scroll offset, wherever the visitor
 * came from: for another list, or when a card held open is let go.
 */
export function pickFeatured({
  tops,
  scrollY,
  viewport,
  range,
  current,
}: PickFeaturedInput): number {
  if (tops.length <= 1 || range <= 0 || scrollY <= 0) return 0;

  const borders = bordersOf({ tops, viewport, range });
  // The borders rise, so the ones already passed come first.
  const passed = borders.filter((border) => border <= scrollY).length;
  const raw = Math.max(0, passed - 1);
  // A filter can leave fewer cards than the one that was featured.
  const kept = Math.min(Math.max(current, 0), tops.length - 1);
  if (raw >= kept) return raw;

  // Going up: hold the card a little above its border, so a trembling finger
  // does not switch back and forth.
  const border = borders[kept] ?? 0;
  const before = Math.max(0, borders[kept - 1] ?? 0);
  const hold = Math.min(HYSTERESIS, (border - before) / 2);
  return scrollY < border - hold ? raw : kept;
}

/**
 * How far the page has to scroll for every card to get its turn both ways,
 * with room to keep a name still when the card above opens (`lift`).
 */
export function neededRange(count: number, lift: number): number {
  return count > 1 ? lift + count * LEAST_STEP + END_MARGIN : 0;
}

export type StepFeaturedInput = PickFeaturedInput & {
  /** How far the page scrolls as it is drawn now. */
  room: number;
  /** Px a name moves down inside its card when the card opens. */
  lift: number;
  /** Scroll offset of the last switch, moved along with the held name. */
  from: number;
};

/**
 * The card to feature while the visitor scrolls, and the offset of the switch.
 *
 * Holding a name still moves the offset at every switch (`from` moves with
 * it), so the borders alone could undo a switch. Each card therefore also
 * keeps its place for a stretch of scroll, in either direction. A card above
 * opens only once the page has room below to hold its name still.
 */
export function stepFeatured(input: StepFeaturedInput): {
  index: number;
  from: number;
} {
  const { tops, scrollY, range, room, lift } = input;
  const last = tops.length - 1;
  if (last < 1 || range <= 0 || scrollY <= 0) return { index: 0, from: 0 };

  const borders = bordersOf(input);
  const step = Math.min(MAX_STEP, Math.max(0, room - lift) / (last + 1));
  const current = Math.min(Math.max(input.current, 0), last);
  let index = current;
  let from = input.from;
  while (index < last) {
    const stretch = Math.max(0, room - from) / (last - index);
    const next = Math.max(
      borders[index + 1] ?? 0,
      from + Math.min(MAX_STEP, stretch),
    );
    if (scrollY < next) break;
    index += 1;
    from = next;
  }
  if (index > current) return { index, from };

  while (index > 0) {
    const border = borders[index] ?? 0;
    const before = Math.max(0, borders[index - 1] ?? 0);
    const leave = border - Math.min(HYSTERESIS, (border - before) / 2);
    const roomy = room - lift - step * (last - index + 1);
    const next = Math.min(
      // With too little room for that, the card above still gets its turn.
      step < END_MARGIN ? leave / 2 : Math.min(leave, roomy),
      from - Math.min(MAX_STEP, Math.max(0, from) / index),
    );
    if (scrollY >= next) break;
    index -= 1;
    from = next;
  }
  return { index, from };
}
