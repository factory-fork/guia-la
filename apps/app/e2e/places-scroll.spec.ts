import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

/**
 * Issue #259 on the real page: the place the visitor scrolls to is the large
 * card, one at a time, and a switch never scrolls the page by itself.
 */

test.afterEach(logPageOnFailure);

const LIST = "/pt-BR/places";
/** Px of one wheel turn, small so no card is passed over; the first is slow. */
const SLOW_STEP = 8;
const STEP = 24;
/** Heights and offsets can end in a fraction of a pixel. */
const ROUNDING = 1;

const slugs = placesFor("pt-BR").map(({ slug }) => slug);

type Card = {
  slug: string;
  large: boolean;
  top: number;
  bottom: number;
  name: number;
};
type Shot = { y: number; end: number; cards: Card[] };

const listOf = (page: Page) => page.getByTestId("places-list").last();

/** The page two frames from now, when a switch has been drawn. */
function read(page: Page): Promise<Shot> {
  return listOf(page).evaluate(async (list) => {
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
    }
    const links = list.querySelectorAll<HTMLElement>('[data-testid^="place-"]');
    return {
      y: list.scrollTop,
      end: list.scrollHeight - list.clientHeight,
      cards: Array.from(links, (link) => {
        const box = link.parentElement!.getBoundingClientRect();
        const name = link.querySelector('[role="heading"]')!;
        return {
          slug: link.dataset.testid!.replace("place-", ""),
          large: name.getAttribute("aria-level") === "2",
          top: box.top,
          bottom: box.bottom,
          name: name.getBoundingClientRect().top,
        };
      }),
    };
  });
}

const largeOf = ({ cards }: Shot) =>
  cards.filter(({ large }) => large).map(({ slug }) => slug);

/** Opens a list and waits until the page is awake: its cards are measured. */
async function open(page: Page, path = LIST): Promise<string[]> {
  await page.goto(path);
  await expect(listOf(page)).toHaveCSS("overflow-anchor", "none");
  await page.evaluate(() => document.fonts.ready);
  // The offline panel under the list appears once the page is awake.
  await expect(page.getByTestId("save-offline")).toBeVisible();
  const shot = await read(page);
  expect(largeOf(shot)).toEqual([shot.cards[0]!.slug]);
  return shot.cards.map(({ slug }) => slug);
}

/** Writes down every change of the large card, frame by frame. */
async function watchFrames(page: Page) {
  await listOf(page).evaluate((list) => {
    const seen: string[] = [];
    Object.assign(window, { featuredFrames: seen });
    const look = () => {
      const now = Array.from(
        list.querySelectorAll<HTMLElement>('[data-testid^="place-"]'),
      )
        .filter((link) => link.querySelector('[aria-level="2"]'))
        .map((link) => link.dataset.testid!.replace("place-", ""))
        .join("+");
      if (now !== seen.at(-1)) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
}

const framesOf = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { featuredFrames: string[] }).featuredFrames,
  );

type Switch = {
  /** Movement on the screen, less the wheel turn, of the card that opened. */
  opened: { bottom: number; top: number; name: number };
  /** The same for the bottom edge of the lower of the two cards. */
  lowerBottom: number;
  /** How much more one of the two cards grows than the other. */
  allowed: number;
};

/** Turns the wheel to one end, checking the page after every turn. */
async function wheel(
  page: Page,
  direction: 1 | -1,
  step: number,
): Promise<Switch[]> {
  const switches: Switch[] = [];
  let before = await read(page);
  const box = (await listOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  while (direction === 1 ? before.y < before.end - ROUNDING : before.y > 0) {
    const to = before.y + direction * step;
    await page.mouse.wheel(0, direction * step);
    const after = await read(page);
    // Only the wheel moves the page, by its own step or up to the end.
    expect(
      Math.abs(after.y - Math.min(Math.max(to, 0), before.end)),
    ).toBeLessThanOrEqual(ROUNDING);
    const [was, now] = [before, after].map((shot) => {
      expect(largeOf(shot)).toHaveLength(1);
      return shot.cards.findIndex(({ large }) => large);
    }) as [number, number];
    if (was !== now) {
      const moved = (index: number, edge: "top" | "bottom" | "name") =>
        after.cards[index]![edge] -
        before.cards[index]![edge] +
        (after.y - before.y);
      const height = (shot: Shot, index: number) =>
        shot.cards[index]!.bottom - shot.cards[index]!.top;
      const grown = height(after, now) - height(before, now);
      const shrunk = height(before, was) - height(after, was);
      switches.push({
        opened: {
          bottom: moved(now, "bottom"),
          top: moved(now, "top"),
          name: moved(now, "name"),
        },
        lowerBottom: moved(Math.max(was, now), "bottom"),
        allowed: Math.abs(grown - shrunk),
      });
    }
    before = after;
  }
  return switches;
}

/** Down and up again: each card in order, one at a time, and no flicker. */
async function downAndUp(page: Page, order: string[], step = STEP) {
  await watchFrames(page);
  const down = await wheel(page, 1, step);
  expect(await framesOf(page)).toEqual(order);
  const up = await wheel(page, -1, step);
  expect(await framesOf(page)).toEqual([
    ...order,
    ...order.slice(0, -1).reverse(),
  ]);
  for (const { lowerBottom, allowed } of [...down, ...up]) {
    expect(Math.abs(lowerBottom)).toBeLessThanOrEqual(allowed + ROUNDING);
  }
  return { down, up };
}

/** Median and worst size of a movement, in px. */
function summary(values: number[]): string {
  const sorted = values.map(Math.abs).sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[half]!
      : (sorted[half - 1]! + sorted[half]!) / 2;
  return `median ${median.toFixed(1)} px, worst ${sorted.at(-1)!.toFixed(1)} px`;
}

test("the wheel features every place in order, down and up", async ({
  page,
}) => {
  test.slow();
  const order = await open(page);
  expect(order).toEqual(slugs);
  const runs = await downAndUp(page, order, SLOW_STEP);
  for (const [way, switches] of Object.entries(runs)) {
    expect(switches).toHaveLength(order.length - 1);
    console.log(
      [
        `scroll ${way}, ${SLOW_STEP} px a turn: ${switches.length} switches for ${order.length} places`,
        `  opened card, bottom edge: ${summary(switches.map((s) => s.opened.bottom))}`,
        `  opened card, top edge:    ${summary(switches.map((s) => s.opened.top))}`,
        `  opened card, name:        ${summary(switches.map((s) => s.opened.name))}`,
        `  lower card, bottom edge:  ${summary(switches.map((s) => s.lowerBottom))}`,
        `  difference of the two extra heights: ${summary(switches.map((s) => s.allowed))}`,
      ].join("\n"),
    );
  }
});

for (const kind of ["beach", "restaurant"]) {
  test(`a list of one kind reaches its last card: ${kind}`, async ({
    page,
  }) => {
    const order = await open(page, `${LIST}?kind=${kind}`);
    expect(order.length).toBeGreaterThan(1);
    expect(order.length).toBeLessThan(slugs.length);
    await downAndUp(page, order);
  });
}

test("Tab features each card and keeps the focus", async ({ page }) => {
  const order = await open(page);
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  await page.getByTestId("places-search").focus();
  for (let i = 0; (await focused()) !== `place-${order[0]}`; i += 1) {
    expect(i).toBeLessThan(40);
    await page.keyboard.press("Tab");
  }
  for (const [index, slug] of order.entries()) {
    for (const control of ["place", "favorite"]) {
      if (index > 0 || control === "favorite") {
        await page.keyboard.press("Tab");
      }
      const shot = await read(page);
      expect(largeOf(shot)).toEqual([slug]);
      expect(await focused()).toBe(`${control}-${slug}`);
      await expect(page.getByTestId(`${control}-${slug}`)).toBeInViewport();
    }
  }
});

test.describe("reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("features the same places in the same order", async ({ page }) => {
    test.slow();
    const order = await open(page);
    expect(
      await page.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    ).toBe(true);
    await downAndUp(page, order);
  });
});

test.describe("touchscreen", () => {
  test.use({ hasTouch: true });

  test("a finger features every place, and a tap opens a compact one", async ({
    page,
  }) => {
    const order = await open(page);
    await watchFrames(page);
    const client = await page.context().newCDPSession(page);
    const box = (await listOf(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const middle = box.y + box.height / 2;
    /** Drags the list with one finger, 200 px at a time, to one end. */
    const drag = async (direction: 1 | -1) => {
      let { y, end } = await read(page);
      while (direction === 1 ? y < end - ROUNDING : y > 0) {
        const from = middle + direction * 100;
        await client.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y: from }],
        });
        for (let moved = 20; moved <= 200; moved += 20) {
          await client.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: from - direction * moved }],
          });
          const now = await read(page);
          // The list only follows the finger, never back or ahead of it.
          expect((now.y - y) * direction).toBeGreaterThanOrEqual(-ROUNDING);
          expect((now.y - y) * direction).toBeLessThanOrEqual(20 + ROUNDING);
          expect(largeOf(now)).toHaveLength(1);
          ({ y, end } = now);
        }
        await client.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        ({ y, end } = await read(page));
      }
    };
    await drag(1);
    expect(await framesOf(page)).toEqual(order);
    await drag(-1);
    expect(await framesOf(page)).toEqual([
      ...order,
      ...order.slice(0, -1).reverse(),
    ]);

    const second = page.getByTestId(`place-${order[1]}`);
    await expect(second.locator('[aria-level="3"]')).toHaveCount(1);
    await second.tap();
    await expect(page).toHaveURL(new RegExp(`${LIST}/${order[1]}$`));
  });
});
