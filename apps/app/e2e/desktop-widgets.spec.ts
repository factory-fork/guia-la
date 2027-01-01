// The wide layout of boats, tides, weather and moto-taxi (issue #286), on the
// built site. The API is answered here with invented data at a fixed time, so
// every box is the same on every run.
//
// Failure classes served: a page that stays a phone column on a computer,
// content that scrolls sideways or gets too wide to read, a Tab order that
// differs from what the eye reads, and a phone page that moved.
import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";
import { serve, tideCurve, type Answers } from "./widget-data";

test.afterEach(logPageOnFailure);

// A loaded machine draws the first answer slowly.
test.setTimeout(90_000);
const SLOW = { timeout: 20_000 };

const PAGES = {
  boats: {
    path: "/pt-BR/widgets/transport",
    ready: '[data-testid="next-row"]',
    boxes: [
      "page-hero",
      "next-departure",
      "tab-r-0123456789abcdef",
      "today",
      "next-row",
    ],
  },
  tides: {
    path: "/pt-BR/widgets/tides",
    ready: '[data-testid="next-tide-row"]',
    boxes: ["page-hero", "next-tide", "next-tide-row"],
  },
  weather: {
    path: "/pt-BR/weather",
    ready: '[data-testid="weather-days"]',
    boxes: [
      "weather-sky",
      "weather-next-hours",
      "weather-tiles",
      "weather-sun-panel",
      "weather-days",
      "weather-source",
    ],
  },
  mototaxi: {
    path: "/pt-BR/widgets/local-services",
    ready: '[data-testid="local-service-condutor-e"]',
    boxes: [
      "page-hero",
      "tab-all",
      "local-service-condutor-a",
      "local-service-condutor-b",
      "local-service-condutor-e",
    ],
  },
} as const;

type Name = keyof typeof PAGES;
const NAMES = Object.keys(PAGES) as Name[];

/**
 * At 390 x 844, [x, y, width, height], measured before the wide layout. The
 * tides row was measured again on main with its "now" line (#278, #292).
 */
const PHONE: Record<Name, Record<string, number[]>> = {
  boats: {
    "page-hero": [0, 52, 390, 296],
    "next-departure": [0, 348, 390, 248],
    "tab-r-0123456789abcdef": [20, 658, 175, 44],
    today: [16, 817, 358, 280],
    "next-row": [16, 869, 358, 72],
  },
  tides: {
    "page-hero": [0, 52, 390, 296],
    "next-tide": [0, 348, 390, 162],
    "next-tide-row": [16, 723, 358, 52],
  },
  weather: {
    "weather-sky": [0, 52, 390, 196],
    "weather-next-hours": [16, 460, 358, 230],
    "weather-tiles": [16, 714, 358, 232],
    "weather-sun-panel": [16, 970, 358, 162],
    "weather-days": [16, 1156, 358, 314],
    "weather-source": [16, 1494, 358, 76],
  },
  mototaxi: {
    "page-hero": [0, 52, 390, 296],
    "tab-all": [20, 368, 117, 44],
    "local-service-condutor-a": [16, 459, 358, 322],
    "local-service-condutor-b": [16, 793, 358, 322],
    "local-service-condutor-e": [16, 1795, 358, 322],
  },
};

async function open(
  page: Page,
  name: Name,
  width: number,
  height = 900,
  answers: Answers = {},
): Promise<void> {
  await page.setViewportSize({ width, height });
  await serve(page, answers);
  await page.goto(PAGES[name].path);
  await expect(page.locator(PAGES[name].ready).first()).toBeVisible(SLOW);
  await page.evaluate(() => document.fonts.ready);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

async function box(page: Page, testId: string): Promise<Box> {
  const found = await page.getByTestId(testId).first().boundingBox();
  if (!found) throw new Error(`no box for ${testId}`);
  return {
    ...found,
    right: found.x + found.width,
    bottom: found.y + found.height,
  };
}

/** Right of `left`, and starting before `left` ends. */
function beside(left: Box, right: Box) {
  expect(right.x).toBeGreaterThanOrEqual(left.right);
  expect(right.y).toBeLessThan(left.bottom);
}

/** What sticks out of the window or is cut off sideways. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) out.push("document");
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const { width: w, height: h, left, right } = el.getBoundingClientRect();
      if (w === 0 || h === 0) continue;
      if (left < -1 || right > width + 1) {
        out.push(
          `outside: ${el.dataset.testid ?? el.textContent?.slice(0, 40)}`,
        );
      }
    }
    return out;
  });

/** The longest line of text on the page, in px. */
const longestLine = (page: Page) =>
  page.evaluate(() => {
    let longest = 0;
    const range = document.createRange();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        longest = Math.max(longest, rect.width);
      }
    }
    return longest;
  });

/**
 * Tab through the page. The eye reads one column to its end and then the next,
 * and a grid row by row: focus must go the same way.
 */
async function tabStops(page: Page) {
  const stops: {
    name: string;
    column: number | null;
    x: number;
    y: number;
  }[] = [];
  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el.dataset.seen) return null;
      // The site header and the bottom bar are not this page's.
      if (el.closest('header, nav, [role="banner"], [role="navigation"]')) {
        return { own: false, name: "", column: null, x: 0, y: 0 };
      }
      el.dataset.seen = "true";
      // The column it is in: nothing for a page's full-width parts.
      const column = el.closest<HTMLElement>('[data-layout="column"]');
      const rect = el.getBoundingClientRect();
      const top = document.querySelector(
        '[data-testid="page-hero"], [data-testid="weather-sky"]',
      )!;
      return {
        name: el.dataset.testid ?? el.textContent ?? el.tagName,
        own: true,
        column: column ? column.getBoundingClientRect().x : null,
        x: rect.x,
        y: rect.y - top.getBoundingClientRect().y,
      };
    });
    if (stop?.own) stops.push(stop);
  }
  return stops;
}

for (const name of NAMES) {
  test.describe(name, () => {
    test("keeps every box of the phone", async ({ page }) => {
      await open(page, name, 390, 844);
      const boxes: Record<string, number[]> = {};
      for (const id of PAGES[name].boxes) {
        const { x, y, width, height } = await box(page, id);
        boxes[id] = [x, y, width, height].map(Math.round);
      }
      expect(boxes).toEqual(PHONE[name]);
    });

    for (const width of [390, 768, 1024, 1440, 1920]) {
      test(`fits a window of ${width} px`, async ({ page }) => {
        await open(page, name, width);
        expect(await sideways(page)).toEqual([]);
        expect(await longestLine(page)).toBeLessThanOrEqual(640);
      });
    }

    for (const width of [1440, 1920]) {
      test(`keeps its content to 1200 px at ${width}`, async ({ page }) => {
        await open(page, name, width);
        for (const id of PAGES[name].boxes) {
          const found = await box(page, id);
          expect(found.x, id).toBeGreaterThanOrEqual((width - 1200) / 2);
          expect(found.right, id).toBeLessThanOrEqual((width + 1200) / 2);
        }
      });
    }
  });
}

for (const width of [1024, 1440, 1920]) {
  test.describe(`side by side at ${width}`, () => {
    test("boats: title and next boat, then timetables", async ({ page }) => {
      await open(page, "boats", width);
      const hero = await box(page, "page-hero");
      const next = await box(page, "next-departure");
      const times = await box(page, "today");
      beside(hero, await box(page, "tab-r-0123456789abcdef"));
      beside(next, times);
      expect(next.y).toBeGreaterThanOrEqual(hero.bottom - 1);
      expect(next.x).toBe(hero.x);
    });

    test("tides: the next tide, then the table and weather", async ({
      page,
    }) => {
      await open(page, "tides", width);
      const hero = await box(page, "page-hero");
      const now = await box(page, "next-tide");
      const row = await box(page, "next-tide-row");
      beside(hero, row);
      expect(now.x).toBe(hero.x);
      const weather = await page
        .getByRole("link", { name: /previsão|tempo/i })
        .last()
        .boundingBox();
      expect(weather!.x).toBeGreaterThanOrEqual(hero.right);
    });

    test("tides: the curve and weather stand on the right, unstretched", async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await serve(page, { tides: tideCurve });
      await page.goto(PAGES.tides.path);
      const bars = page.getByTestId("tide-bar");
      await expect(bars.first()).toBeVisible(SLOW);
      const hero = await box(page, "page-hero");
      const from = (await bars.first().boundingBox())!;
      const to = (await bars.last().boundingBox())!;
      expect(from.x).toBeGreaterThanOrEqual(hero.right);
      expect(from.y).toBeLessThan(hero.bottom);
      // Wider than tall by no more than a phone's chart is, twice over.
      expect(to.x + to.width - from.x).toBeLessThanOrEqual(600);
    });

    test("weather: the sky, then the hours and the rest", async ({ page }) => {
      await open(page, "weather", width);
      const sky = await box(page, "weather-sky");
      for (const id of [
        "weather-next-hours",
        "weather-tiles",
        "weather-sun-panel",
        "weather-days",
      ]) {
        expect((await box(page, id)).x, id).toBeGreaterThanOrEqual(sky.right);
      }
      beside(sky, await box(page, "weather-next-hours"));
    });

    test("moto-taxi: tabs and intro above a grid of drivers", async ({
      page,
    }) => {
      await open(page, "mototaxi", width);
      const tab = await box(page, "tab-all");
      const a = await box(page, "local-service-condutor-a");
      const b = await box(page, "local-service-condutor-b");
      expect(tab.bottom).toBeLessThanOrEqual(a.y);
      beside(a, b);
      expect(b.y).toBe(a.y);
      expect(b.width).toBeCloseTo(a.width, 0);
    });
  });
}

test("moto-taxi: a grid at 768", async ({ page }) => {
  await open(page, "mototaxi", 768);
  const a = await box(page, "local-service-condutor-a");
  const b = await box(page, "local-service-condutor-b");
  beside(a, b);
  expect(b.width).toBeCloseTo(a.width, 0);
});

for (const width of [768, 1440]) {
  test(`moto-taxi: drivers show without scrolling at ${width}`, async ({
    page,
  }) => {
    await open(page, "mototaxi", width);
    expect((await box(page, "local-service-condutor-a")).y).toBeLessThan(450);
  });
}

test("a drawing with nothing under it has four round corners", async ({
  page,
}) => {
  const corner = (el: Element) => getComputedStyle(el).borderBottomLeftRadius;
  await open(page, "weather", 1440);
  const sky = page.getByTestId("weather-sky").locator("..");
  expect(await sky.evaluate(corner)).toBe("28px");
  await page.setViewportSize({ width: 1440, height: 900 });
  await serve(page, { tides: tideCurve });
  await page.goto(PAGES.tides.path);
  await expect(page.getByTestId("tide-bar").first()).toBeVisible(SLOW);
  expect(await page.getByTestId("page-hero").evaluate(corner)).toBe("28px");
});

for (const name of NAMES) {
  test(`${name}: Tab goes the way the eye reads at 1440`, async ({ page }) => {
    await open(page, name, 1440);
    const stops = await tabStops(page);
    expect(stops.length).toBeGreaterThan(1);
    const read = [...stops].sort((a, b) => {
      const columns = (a.column ?? -1) - (b.column ?? -1);
      if (a.column !== null && b.column !== null && columns) return columns;
      // The same row, within a few px, is read from the left.
      return Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x;
    });
    expect(stops.map((s) => s.name)).toEqual(read.map((s) => s.name));
  });

  test(`${name}: a failed read leaves no empty half at 1440`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await serve(page, { down: true });
    await page.goto(PAGES[name].path);
    const alert =
      name === "weather"
        ? page.getByTestId("weather-sky")
        : page.getByRole("alert").first();
    await expect(alert).toBeVisible(SLOW);
    const found = (await alert.boundingBox())!;
    const middle = found.x + found.width / 2;
    if (name === "weather") {
      // Nothing to put beside it: the sky is in the middle of the window.
      await expect(
        page.getByRole("button", { name: "Tentar novamente" }),
      ).toBeVisible();
      expect(Math.abs(middle - 720)).toBeLessThan(24);
    } else {
      expect(middle).toBeGreaterThan(720);
      expect((await box(page, "page-hero")).right).toBeLessThanOrEqual(found.x);
    }
    expect(await sideways(page)).toEqual([]);
  });
}
