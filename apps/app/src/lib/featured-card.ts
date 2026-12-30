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
/** Px of scroll for each card on a page made longer to give them a turn. */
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

/** What an unknown compact height counts as; the real one may be taller. */
export function largestKnown(heights: CompactTopsInput["heights"]): number {
  return Math.max(0, ...heights.map((height) => height ?? 0));
}

/**
 * Tops of the cards as if all were compact. An unknown height counts as the
 * largest known one. A caller that needs borders that stay keeps using that
 * estimate after the real height is known.
 */
export function compactTops({
  firstTop,
  heights,
  gap,
}: CompactTopsInput): number[] {
  const largest = largestKnown(heights);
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
  // Leave at least one pixel per transition when the range permits it.
  const end =
    range - Math.min(END_MARGIN, range / 4, Math.max(0, range - last));
  const step = Math.min(MAX_STEP, end / last);
  return tops.map((top, k) => Math.min(top - line, end - (last - k) * step));
}

/** How far a page has to scroll to give each of `count` cards its turn. */
export function leastRange(count: number): number {
  return count > 1 ? count * LEAST_STEP + END_MARGIN : 0;
}

/** Index of the card to feature at this scroll offset. */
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
