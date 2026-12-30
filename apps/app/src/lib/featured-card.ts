/**
 * Featured-card selection for the places list (issue #259).
 *
 * Pure functions over compact positions and scroll metrics: no React, no DOM,
 * and no drawn card position. The implementation lands after the red tests.
 */

export type CompactTopsInput = {
  firstTop: number;
  heights: readonly (number | undefined)[];
  gap: number;
};

export type PickFeaturedInput = {
  tops: readonly number[];
  scrollY: number;
  viewport: number;
  range: number;
  current: number;
};

export function compactTops({ firstTop, heights }: CompactTopsInput): number[] {
  return heights.map(() => firstTop);
}

export function pickFeatured(_input: PickFeaturedInput): number {
  return 0;
}
