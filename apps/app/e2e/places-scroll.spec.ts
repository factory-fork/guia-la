import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

/**
 * Issue #259 on the real page: the place the visitor scrolls to is the large
 * card, one at a time, and a switch never moves the name of the card that
 * opens nor writes the scroll offset while the page moves.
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
/**
 * `y` is how far the content is drawn above the top of the list. `offset` is
 * the browser's own, which differs while a name is held still.
 */
type Shot = { y: number; end: number; offset: number; cards: Card[] };

const listOf = (page: Page) => page.getByTestId("places-list").last();

/** The page two frames from now, when a switch has been drawn. */
function read(page: Page): Promise<Shot> {
  return listOf(page).evaluate(async (list) => {
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
    }
    const links = list.querySelectorAll<HTMLElement>('[data-testid^="place-"]');
    const content = list.firstElementChild!.getBoundingClientRect();
    return {
      y: list.getBoundingClientRect().top - content.top,
      end: content.height - list.clientHeight,
      offset: list.scrollTop,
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

/** Movement on the screen, less the wheel turn, of the card that opened. */
type Switch = { bottom: number; top: number; name: number };

/** Turns the wheel to one end, checking the page after every turn. */
async function wheel(
  page: Page,
  direction: 1 | -1,
  step: number,
): Promise<Switch[]> {
  const switches: Switch[] = [];
  let shortened = 0;
  let before = await read(page);
  const box = (await listOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  while (direction === 1 ? before.y < before.end - ROUNDING : before.y > 0) {
    const to = before.y + direction * step;
    await page.mouse.wheel(0, direction * step);
    const after = await read(page);
    const asked = Math.min(Math.max(to, 0), before.end) - before.y;
    // Going up, the browser's offset can run out while a name is held. That
    // turn ends there; the page then has its whole way up again.
    const turned = Math.max(asked, -before.offset);
    if (turned - asked > ROUNDING) shortened += 1;
    const [was, now] = [before, after].map((shot) => {
      expect(largeOf(shot)).toHaveLength(1);
      return shot.cards.findIndex(({ large }) => large);
    }) as [number, number];
    const moved = (index: number, edge: "top" | "bottom" | "name") =>
      after.cards[index]![edge] - before.cards[index]![edge] + turned;
    // The name of the large card moves by the wheel turn and nothing else,
    // whether it was open before or opens now.
    expect(Math.abs(moved(now, "name"))).toBeLessThanOrEqual(ROUNDING);
    if (was !== now) {
      switches.push({
        bottom: moved(now, "bottom"),
        top: moved(now, "top"),
        name: moved(now, "name"),
      });
    }
    before = after;
  }
  // Never more often than the page has cards to open on the way.
  expect(shortened).toBeLessThanOrEqual(direction === 1 ? 0 : switches.length);
  console.log(`${shortened} wheel turns cut short, way ${direction}`);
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
  for (const switches of [down, up]) {
    expect(switches).toHaveLength(order.length - 1);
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
    console.log(
      [
        `scroll ${way}, ${SLOW_STEP} px a turn: ${switches.length} switches for ${order.length} places`,
        `  opened card, bottom edge: ${summary(switches.map((s) => s.bottom))}`,
        `  opened card, top edge:    ${summary(switches.map((s) => s.top))}`,
        `  opened card, name:        ${summary(switches.map((s) => s.name))}`,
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

test("a mouse opens the cards of a list that fits by pointing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1300 });
  const order = await open(page, `${LIST}?kind=restaurant`);
  const start = await read(page);
  expect(start.end).toBeLessThanOrEqual(0);
  for (const slug of [order[1]!, order[0]!]) {
    await page.getByTestId(`place-${slug}`).hover();
    await expect.poll(async () => largeOf(await read(page))).toEqual([slug]);
    // Nothing is held on a page that cannot scroll, so nothing slips later.
    const opened = await read(page);
    expect(opened.y).toBe(start.y);
    await page.waitForTimeout(300);
    expect(await read(page)).toEqual(opened);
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

/** Notes each write of the scroll offset that comes while the page moves. */
async function watchWrites(page: Page) {
  await listOf(page).evaluate((list) => {
    const early: number[] = [];
    Object.assign(window, { earlyWrites: early });
    const offset = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollTop",
    )!;
    let last = -Infinity;
    list.addEventListener("scroll", () => (last = performance.now()));
    Object.defineProperty(list, "scrollTop", {
      configurable: true,
      get: () => offset.get!.call(list) as number,
      set: (y: number) => {
        const quiet = performance.now() - last;
        // At the top edge the browser has ended the scroll by itself.
        if (quiet < 100 && offset.get!.call(list) > 0) early.push(quiet);
        offset.set!.call(list, y);
      },
    });
  });
}

const earlyWrites = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { earlyWrites: number[] }).earlyWrites,
  );

test.describe("touchscreen", () => {
  test.use({ hasTouch: true });

  /** One finger on the middle of the list. */
  async function finger(page: Page) {
    const client = await page.context().newCDPSession(page);
    const box = (await listOf(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const middle = box.y + box.height / 2;
    const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: y === undefined ? [] : [{ x, y }],
      });
    return { middle, send };
  }

  for (const { name, path, height } of [
    { name: "the whole list", path: LIST, height: 844 },
    // Without extra room this list fits the screen and cannot scroll.
    {
      name: "a short list on a tall screen",
      path: `${LIST}?kind=restaurant`,
      height: 1300,
    },
  ]) {
    test(`a finger features every place, and a tap opens a compact one: ${name}`, async ({
      page,
    }) => {
      test.slow();
      await page.setViewportSize({ width: 390, height });
      const order = await open(page, path);
      expect(order.length).toBeGreaterThan(1);
      await watchFrames(page);
      await watchWrites(page);
      const { middle, send } = await finger(page);
      /** Drags the list with one finger, 200 px at a time, to one end. */
      const drag = async (direction: 1 | -1) => {
        let before = await read(page);
        while (
          direction === 1 ? before.y < before.end - ROUNDING : before.y > 0
        ) {
          const from = middle + direction * 100;
          await send("touchStart", from);
          for (let moved = 20; moved <= 200; moved += 20) {
            await send("touchMove", from - direction * moved);
            const now = await read(page);
            expect(largeOf(now)).toHaveLength(1);
            const large = now.cards.findIndex((card) => card.large);
            const followed =
              (before.cards[large]!.name - now.cards[large]!.name) * direction;
            // The name only follows the finger, never back or ahead of it.
            expect(followed).toBeGreaterThanOrEqual(-ROUNDING);
            expect(followed).toBeLessThanOrEqual(20 + ROUNDING);
            before = now;
          }
          await send("touchEnd");
          before = await read(page);
        }
      };
      await drag(1);
      expect(await framesOf(page)).toEqual(order);
      await drag(-1);
      expect(await framesOf(page)).toEqual([
        ...order,
        ...order.slice(0, -1).reverse(),
      ]);
      expect(await earlyWrites(page)).toEqual([]);

      const second = page.getByTestId(`place-${order[1]}`);
      await expect(second.locator('[aria-level="3"]')).toHaveCount(1);
      await second.tap();
      await expect(page).toHaveURL(new RegExp(`${LIST}/${order[1]}$`));
    });
  }

  test("a flick keeps its momentum through a switch, down and up", async ({
    page,
  }) => {
    const order = await open(page);
    await watchWrites(page);
    const client = await page.context().newCDPSession(page);
    const box = (await listOf(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const middle = box.y + box.height / 2;
    /** Px the page goes on by itself after a switch; 0 without a switch. */
    const flick = async (direction: 1 | -1) => {
      // The browser takes the speed at the end from these times; without
      // them it sees a finger that stopped, and no momentum.
      let timestamp = Date.now() / 1000;
      const send = (
        type: "touchStart" | "touchMove" | "touchEnd",
        y?: number,
      ) =>
        client.send("Input.dispatchTouchEvent", {
          type,
          timestamp: (timestamp += 0.016),
          touchPoints: y === undefined ? [] : [{ x, y }],
        });
      const from = middle + direction * 140;
      await send("touchStart", from);
      for (let moved = 40; moved <= 280; moved += 40) {
        await send("touchMove", from - direction * moved);
      }
      await send("touchEnd");
      // Every frame until the page has been still for 20 of them.
      const frames = await listOf(page).evaluate(async (list) => {
        const seen: { large: string; y: number }[] = [];
        for (let still = 0; still < 20;) {
          await new Promise((drawn) => requestAnimationFrame(drawn));
          const large = list
            .querySelector('[aria-level="2"]')!
            .closest<HTMLElement>('[data-testid^="place-"]')!.dataset.testid!;
          const y = -list.firstElementChild!.getBoundingClientRect().top;
          const last = seen.at(-1);
          still = last?.large === large && last.y === y ? still + 1 : 0;
          seen.push({ large, y });
        }
        return seen;
      });
      const at = frames.findIndex(
        ({ large }, frame) => frame > 0 && large !== frames[frame - 1]!.large,
      );
      return at < 0 ? 0 : (frames.at(-1)!.y - frames[at]!.y) * direction;
    };
    for (const direction of [1, -1] as const) {
      let longest = 0;
      for (let turn = 0; turn < order.length && longest < 20; turn += 1) {
        longest = Math.max(longest, await flick(direction));
      }
      expect(longest).toBeGreaterThanOrEqual(20);
    }
    // At rest the held offset is folded into the scroll offset.
    await expect
      .poll(() =>
        listOf(page).evaluate(
          (list) => (list.firstElementChild as HTMLElement).style.transform,
        ),
      )
      .toBe("");
    expect(await earlyWrites(page)).toEqual([]);
  });
});
