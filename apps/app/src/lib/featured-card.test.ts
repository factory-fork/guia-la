import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { compactTops, leastRange, pickFeatured } from "./featured-card";

type Metrics = {
  tops: readonly number[];
  viewport: number;
  range: number;
};

function sweepDown(
  metrics: Metrics,
  step = 1,
  start = 0,
  end = metrics.range,
): {
  order: number[];
  changes: { from: number; to: number; scrollY: number }[];
} {
  let current = 0;
  const order = [0];
  const changes: { from: number; to: number; scrollY: number }[] = [];
  for (let scrollY = start; scrollY <= end; scrollY += step) {
    const next = pickFeatured({
      ...metrics,
      scrollY,
      current,
    });
    if (next !== current) {
      order.push(next);
      changes.push({ from: current, to: next, scrollY });
    }
    current = next;
  }
  return { order, changes };
}

function sweepUp(
  metrics: Metrics,
  start: number,
  end = 0,
): {
  order: number[];
  changes: { from: number; to: number; scrollY: number }[];
} {
  let current = pickFeatured({ ...metrics, scrollY: start, current: 0 });
  const order = [current];
  const changes: { from: number; to: number; scrollY: number }[] = [];
  for (let scrollY = start; scrollY >= end; scrollY -= 1) {
    const next = pickFeatured({ ...metrics, scrollY, current });
    if (next !== current) {
      order.push(next);
      changes.push({ from: current, to: next, scrollY });
    }
    current = next;
  }
  return { order, changes };
}

describe("compactTops", () => {
  it("stacks compact card tops from the first top, heights and gap", () => {
    expect(
      compactTops({ firstTop: 20, heights: [50, 80, 60], gap: 10 }),
    ).toEqual([20, 80, 170]);
  });

  it("counts an unknown compact height as the largest known one", () => {
    const unknown = compactTops({
      firstTop: 20,
      heights: [undefined, 50, 120, 80],
      gap: 10,
    });
    expect(unknown).toEqual([20, 150, 210, 340]);

    const learned = compactTops({
      firstTop: 20,
      heights: [40, 50, 120, 80],
      gap: 10,
    });
    expect(learned).toEqual([20, 70, 130, 260]);

    // A height below the largest only lowers later tops.
    expect(learned[0]).toBe(unknown[0]);
    for (let i = 1; i < learned.length; i++) {
      expect(learned[i]).toBeLessThanOrEqual(unknown[i]!);
    }
  });

  // A taller one would flip it: the hook keeps its estimate, see its tests.
  it("never flips the choice back when an unknown height is learned that is not the largest", () => {
    const unknown = compactTops({
      firstTop: 100,
      heights: [undefined, 96, 120, 84],
      gap: 12,
    });
    const learned = compactTops({
      firstTop: 100,
      heights: [70, 96, 120, 84],
      gap: 12,
    });

    for (let scrollY = 0; scrollY <= 2000; scrollY += 7) {
      const before = pickFeatured({
        tops: unknown,
        scrollY,
        viewport: 800,
        range: 2000,
        current: 0,
      });
      const after = pickFeatured({
        tops: learned,
        scrollY,
        viewport: 800,
        range: 2000,
        current: 0,
      });
      expect(after).toBeGreaterThanOrEqual(before);
    }
  });
});

describe("pickFeatured", () => {
  it("keeps the first card featured at the top and under overscroll", () => {
    const metrics = {
      tops: [120, 220, 320, 420],
      viewport: 844,
      range: 1200,
    };
    for (const scrollY of [-120, -1, 0, 1, 50, 99]) {
      expect(pickFeatured({ ...metrics, scrollY, current: 0 })).toBe(0);
    }
    expect(pickFeatured({ ...metrics, scrollY: 100, current: 0 })).toBe(1);
  });

  it("reaches the last card at the end of the page and beyond", () => {
    const metrics = {
      tops: [120, 220, 320, 420],
      viewport: 844,
      range: 1200,
    };
    expect(pickFeatured({ ...metrics, scrollY: 200, current: 1 })).toBe(2);
    expect(pickFeatured({ ...metrics, scrollY: 300, current: 2 })).toBe(3);
    expect(pickFeatured({ ...metrics, scrollY: 1200, current: 0 })).toBe(3);
    expect(pickFeatured({ ...metrics, scrollY: 99999, current: 0 })).toBe(3);
  });

  it("keeps the single card featured at any scroll", () => {
    for (const scrollY of [-50, 0, 100, 99999]) {
      expect(
        pickFeatured({
          tops: [10],
          scrollY,
          viewport: 844,
          range: 1000,
          current: 0,
        }),
      ).toBe(0);
    }
  });

  it("keeps the first card on a list that cannot scroll", () => {
    const tops = [0, 100, 200];
    expect(
      pickFeatured({ tops, scrollY: 200, viewport: 800, range: 0, current: 0 }),
    ).toBe(0);
    expect(
      pickFeatured({ tops, scrollY: 200, viewport: 800, range: 0, current: 2 }),
    ).toBe(0);
    expect(
      pickFeatured({
        tops,
        scrollY: 200,
        viewport: 800,
        range: -40,
        current: 1,
      }),
    ).toBe(0);
  });

  it("reaches every card on a page that scrolls only 40 px", () => {
    const metrics = {
      tops: [0, 90, 180, 270, 360],
      viewport: 844,
      range: 40,
    };
    const down = sweepDown(metrics);
    expect(down.order).toEqual([0, 1, 2, 3, 4]);

    const up = sweepUp(metrics, 40);
    expect(up.order).toEqual([4, 3, 2, 1, 0]);
  });

  it("reaches every card in both directions on a 10 px desktop range", () => {
    const metrics = {
      tops: Array.from({ length: 10 }, (_, k) => 100 + k * 100),
      viewport: 800,
      range: 10,
    };
    const order = Array.from({ length: 10 }, (_, k) => k);
    expect(sweepDown(metrics).order).toEqual(order);
    expect(sweepUp(metrics, metrics.range).order).toEqual(order.reverse());
  });

  it("reaches every card on the shortest page a touchscreen gets", () => {
    for (const count of [2, 3, 10]) {
      const range = leastRange(count);
      const metrics = {
        tops: Array.from({ length: count }, (_, k) => 336 + k * 112),
        viewport: 1300,
        range,
      };
      const order = Array.from({ length: count }, (_, k) => k);
      expect(sweepDown(metrics).order).toEqual(order);
      expect(sweepUp(metrics, range).order).toEqual(order.reverse());
    }
    expect(leastRange(1)).toBe(0);
  });

  it("works on a filtered list and clamps a current from outside it", () => {
    const tops = compactTops({
      firstTop: 60,
      heights: [100, 140, 80],
      gap: 10,
    });
    expect(tops).toEqual([60, 170, 320]);

    const metrics = { tops, viewport: 800, range: 900 };
    const down = sweepDown(metrics);
    expect(down.order).toEqual([0, 1, 2]);

    expect(pickFeatured({ ...metrics, scrollY: 900, current: 99 })).toBe(2);
    expect(pickFeatured({ ...metrics, scrollY: 1, current: -4 })).toBe(0);

    // One remaining filtered card always stays featured.
    expect(
      pickFeatured({
        tops: [60],
        scrollY: 900,
        viewport: 800,
        range: 900,
        current: 4,
      }),
    ).toBe(0);
  });

  it("goes down immediately and up with hysteresis at each border", () => {
    const metrics = {
      tops: [100, 200, 300, 400],
      viewport: 800,
      range: 2000,
    };
    const at = (scrollY: number, current: number) =>
      pickFeatured({ ...metrics, scrollY, current });

    // Down: switches at the border.
    expect(at(100, 0)).toBe(1);
    expect(at(200, 1)).toBe(2);
    expect(at(300, 2)).toBe(3);

    // Up: keeps the current card for 16 px below its border, then drops.
    expect(at(299, 3)).toBe(3);
    expect(at(285, 3)).toBe(3);
    expect(at(284, 3)).toBe(3);
    expect(at(283, 3)).toBe(2);

    expect(at(199, 2)).toBe(2);
    expect(at(184, 2)).toBe(2);
    expect(at(183, 2)).toBe(1);

    expect(at(99, 1)).toBe(1);
    expect(at(84, 1)).toBe(1);
    expect(at(83, 1)).toBe(0);
    expect(at(0, 0)).toBe(0);
  });

  it("does not flicker under a few pixels of jitter at every border", () => {
    const metrics = {
      tops: [100, 220, 340, 480, 620],
      viewport: 800,
      range: 3000,
    };
    const borders = [0, 120, 240, 380, 520];

    for (let k = 1; k < borders.length; k++) {
      const border = borders[k]!;
      let current = k - 1;
      const changes: number[] = [];
      for (let step = 0; step < 24; step++) {
        const scrollY = step % 2 === 0 ? border - 3 : border + 3;
        const next = pickFeatured({ ...metrics, scrollY, current });
        if (next !== current) {
          changes.push(next);
        }
        current = next;
      }
      expect(changes.length).toBeLessThanOrEqual(1);
      expect(changes).toEqual([k]);
      expect(current).toBe(k);
    }
  });

  it("takes no drawn position and has no React import", () => {
    const source = readFileSync(
      join(import.meta.dirname, "featured-card.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+["']react/);
    expect(source).not.toMatch(/require\(\s*["']react/);
    expect(source).not.toMatch(/\bscrollTop\b/);

    const input = {
      tops: [120, 220, 320, 420],
      scrollY: 100,
      viewport: 844,
      range: 1200,
      current: 0,
    };
    const expected = pickFeatured(input);
    const withDrawnPosition = {
      ...input,
      featuredTop: -500,
      featuredBottom: 9999,
      drawnHeight: 400,
    } as unknown as Parameters<typeof pickFeatured>[0];
    expect(pickFeatured(withDrawnPosition)).toBe(expected);
  });
});

describe("featured card layout simulation", () => {
  const cards = [
    { compact: 96, large: 260 },
    { compact: 120, large: 240 },
    { compact: 84, large: 300 },
    { compact: 150, large: 280 },
    { compact: 110, large: 360 },
    { compact: 90, large: 220 },
  ];
  const extras = cards.map(({ compact, large }) => large - compact);
  const gap = 12;
  const firstTop = 140;
  const viewport = 844;
  const range = 2400;
  const tops = compactTops({
    firstTop,
    heights: cards.map(({ compact }) => compact),
    gap,
  });
  const metrics = { tops, viewport, range };

  // Drawn bottom edge of card `index` while `featured` is the large one.
  // Everything after the featured card shifts down by its extra height.
  function drawnBottom(featured: number, index: number): number {
    const shift = index > featured ? extras[featured]! : 0;
    const height =
      index === featured ? cards[index]!.large : cards[index]!.compact;
    return tops[index]! + shift + height;
  }

  it("features every index in order down and up, and keeps the switch boundary bounded", () => {
    expect(tops).toEqual([140, 248, 380, 476, 638, 760]);
    expect(extras).toEqual([164, 120, 216, 130, 250, 130]);

    const down = sweepDown(metrics);
    expect(down.order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(down.changes).toHaveLength(cards.length - 1);

    for (const { from, to } of down.changes) {
      const bottomBefore = drawnBottom(from, to);
      const bottomAfter = drawnBottom(to, to);
      const bound = Math.abs(extras[to]! - extras[from]!);
      expect(Math.abs(bottomAfter - bottomBefore)).toBeLessThanOrEqual(
        bound + 1e-9,
      );
    }

    const up = sweepUp(metrics, range);
    expect(up.order).toEqual([5, 4, 3, 2, 1, 0]);
    expect(up.changes).toHaveLength(cards.length - 1);

    for (const { from, to } of up.changes) {
      // Going up, the lower closing card is what sits below the newly
      // featured (upper) card; its bottom stays within the same bound.
      const lowerBottomBefore = drawnBottom(from, from);
      const lowerBottomAfter = drawnBottom(to, from);
      const bound = Math.abs(extras[to]! - extras[from]!);
      expect(
        Math.abs(lowerBottomAfter - lowerBottomBefore),
      ).toBeLessThanOrEqual(bound + 1e-9);
    }
  });
});
