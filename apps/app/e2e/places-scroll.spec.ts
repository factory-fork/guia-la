import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

/**
 * Issue #259 on the real page: the place the visitor scrolls to is the large
 * card, one at a time. The two cards of a switch trade their room in place: the
 * rest of the page keeps still, and the code never writes the scroll offset.
 */

test.afterEach(logPageOnFailure);

const LIST = "/pt-BR/places";
/** Px of one wheel turn, small so no card is passed over; the first is slow. */
const SLOW_STEP = 8;
const STEP = 24;
/** Heights and offsets can end in a fraction of a pixel. */
const ROUNDING = 1;
/** Most px that what is outside the two cards of a switch may move. */
const OUTSIDE = 20;
/** In the widest column the texts of two large cards can differ by a line. */
const OUTSIDE_WIDE = 24 + ROUNDING;

const slugs = placesFor("pt-BR").map(({ slug }) => slug);

type Card = {
  slug: string;
  large: boolean;
  top: number;
  bottom: number;
  name: number;
};
/** `above` and `below` are the search field and the panel after the list. */
type Shot = {
  y: number;
  end: number;
  above: number;
  below: number;
  cards: Card[];
};

const listOf = (page: Page) => page.getByTestId("places-list").last();

/** The page two frames from now, when a switch has been drawn. */
function read(page: Page): Promise<Shot> {
  return listOf(page).evaluate(async (list) => {
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
    }
    const links = list.querySelectorAll<HTMLElement>('[data-testid^="place-"]');
    const topOf = (id: string) =>
      list.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top;
    return {
      y: list.scrollTop,
      end: list.scrollHeight - list.clientHeight,
      above: topOf("places-search"),
      below: topOf("save-offline"),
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

/** Notes every write of the list's scroll offset by the code of the page. */
async function watchWrites(page: Page) {
  await listOf(page).evaluate((list) => {
    const writes: string[] = [];
    Object.assign(window, { scrollWrites: writes });
    const offset = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollTop",
    )!;
    Object.defineProperty(list, "scrollTop", {
      configurable: true,
      get: () => offset.get!.call(list) as number,
      set: (y: number) => {
        writes.push(`scrollTop = ${y}`);
        offset.set!.call(list, y);
      },
    });
    for (const name of ["scroll", "scrollTo", "scrollBy"] as const) {
      Object.defineProperty(list, name, {
        configurable: true,
        value: () => writes.push(name),
      });
    }
    Element.prototype.scrollIntoView = () => {
      writes.push("scrollIntoView");
    };
  });
}

const writesOf = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { scrollWrites: string[] }).scrollWrites,
  );

/** Movements on the screen at a switch, less the wheel turn. */
type Switch = {
  /** The card that opened. */
  opened: { bottom: number; top: number; name: number };
  /** The name of the card that closed. */
  closedName: number;
  /** The most that anything outside the two cards moved. */
  outside: number;
};

/**
 * Turns the wheel to one end, checking the page after every turn. The mouse
 * rests on the list, at this share of its height.
 */
async function wheel(
  page: Page,
  direction: 1 | -1,
  step: number,
  mouse: number,
): Promise<Switch[]> {
  const switches: Switch[] = [];
  let before = await read(page);
  const box = (await listOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * mouse);
  while (direction === 1 ? before.y < before.end - ROUNDING : before.y > 0) {
    const to = before.y + direction * step;
    await page.mouse.wheel(0, direction * step);
    const after = await read(page);
    // Only the wheel moves the page, by its own step or up to the end, which a
    // switch never brings closer.
    expect(after.end).toBeGreaterThanOrEqual(before.end);
    const reach = Math.min(Math.max(to, 0), before.end);
    expect(Math.abs(after.y - reach)).toBeLessThanOrEqual(ROUNDING);
    const [was, now] = [before, after].map((shot) => {
      expect(largeOf(shot)).toHaveLength(1);
      return shot.cards.findIndex(({ large }) => large);
    }) as [number, number];
    if (was !== now) {
      const moved = (index: number, edge: "top" | "bottom" | "name") =>
        after.cards[index]![edge] -
        before.cards[index]![edge] +
        (after.y - before.y);
      const turned = after.y - before.y;
      const others = before.cards
        .map((_, index) => index)
        .filter((index) => index !== was && index !== now);
      switches.push({
        opened: {
          bottom: moved(now, "bottom"),
          top: moved(now, "top"),
          name: moved(now, "name"),
        },
        closedName: moved(was, "name"),
        outside: Math.max(
          Math.abs(after.above - before.above + turned),
          Math.abs(after.below - before.below + turned),
          ...others.flatMap((index) => [
            Math.abs(moved(index, "top")),
            Math.abs(moved(index, "bottom")),
          ]),
        ),
      });
    }
    before = after;
  }
  return switches;
}

/** Down and up again: each card in order, one at a time, and no flicker. */
async function downAndUp(
  page: Page,
  order: string[],
  step = STEP,
  mouse = 1 / 2,
  most = OUTSIDE,
) {
  await watchFrames(page);
  await watchWrites(page);
  const down = await wheel(page, 1, step, mouse);
  expect(await framesOf(page)).toEqual(order);
  const up = await wheel(page, -1, step, mouse);
  expect(await framesOf(page)).toEqual([
    ...order,
    ...order.slice(0, -1).reverse(),
  ]);
  // One card at a time, also counted from one wheel turn to the next.
  expect(down).toHaveLength(order.length - 1);
  expect(up).toHaveLength(order.length - 1);
  for (const { outside } of [...down, ...up]) {
    expect(outside).toBeLessThanOrEqual(most);
  }
  expect(await writesOf(page)).toEqual([]);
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

/** Every frame until the page has been still for 20 of them. */
const stillness = (page: Page) =>
  listOf(page).evaluate(async (list) => {
    let last = list.scrollTop;
    for (let still = 0; still < 20;) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
      still = list.scrollTop === last ? still + 1 : 0;
      last = list.scrollTop;
    }
  });

async function toEnd(page: Page, order: string[]) {
  await listOf(page).evaluate((list) => {
    list.scrollTop = list.scrollHeight;
  });
  await expect
    .poll(async () => largeOf(await read(page)))
    .toEqual([order.at(-1)]);
  await stillness(page);
  const { y, end } = await read(page);
  expect(y).toBeGreaterThanOrEqual(end - ROUNDING);
}

async function expectTop(page: Page, order: string[]) {
  const shot = await read(page);
  expect(shot.y).toBe(0);
  expect(largeOf(shot)).toEqual([order[0]]);
}

test("the list opens at its top with the first card large", async ({
  page,
}) => {
  const order = await open(page);
  await watchFrames(page);
  // Late measurements and the offline panel must not change it either.
  await page.waitForTimeout(1000);
  await expectTop(page, order);
  expect(await framesOf(page)).toEqual([order[0]]);
});

test("one Home press and one smooth scroll reach the top", async ({ page }) => {
  const order = await open(page);
  await toEnd(page, order);
  await listOf(page).evaluate((list) => {
    list.tabIndex = -1;
    list.focus({ preventScroll: true });
  });
  await page.keyboard.press("Home");
  await stillness(page);
  await expectTop(page, order);

  await toEnd(page, order);
  await listOf(page).evaluate((list) =>
    list.scrollTo({ top: 0, behavior: "smooth" }),
  );
  await stillness(page);
  await expectTop(page, order);
});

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
        `  opened card, bottom edge: ${summary(switches.map((s) => s.opened.bottom))}`,
        `  opened card, top edge:    ${summary(switches.map((s) => s.opened.top))}`,
        `  opened card, name:        ${summary(switches.map((s) => s.opened.name))}`,
        `  closed card, name:        ${summary(switches.map((s) => s.closedName))}`,
        `  outside the two cards:    ${summary(switches.map((s) => s.outside))}`,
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

for (const { name, path, range } of [
  { name: "three beaches", path: `${LIST}?kind=beach`, range: 90 },
  { name: "the whole list", path: LIST, range: 250 },
]) {
  test(`cards passing under a resting mouse keep their order: ${name}, ${range} px range`, async ({
    page,
  }) => {
    const order = await open(page, path);
    await leaveRange(page, range);
    await downAndUp(page, order, SLOW_STEP, 0.7);
  });
}

/** Makes the window as tall as it takes for the page to scroll this far. */
async function leaveRange(page: Page, range: number) {
  const { width, height } = page.viewportSize()!;
  const { end } = await read(page);
  await page.setViewportSize({
    width,
    height: Math.round(height + end - range),
  });
  await expect
    .poll(async () => Math.abs((await read(page)).end - range))
    .toBeLessThanOrEqual(ROUNDING);
}

for (const { name, path, width, range } of [
  { name: "three beaches", path: `${LIST}?kind=beach`, width: 1280, range: 5 },
  { name: "three beaches", path: `${LIST}?kind=beach`, width: 1280, range: 10 },
  { name: "three beaches", path: `${LIST}?kind=beach`, width: 1280, range: 20 },
  { name: "the whole list", path: LIST, width: 390, range: 10 },
]) {
  test(`a page that scrolls only ${range} px keeps its height and features each card: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const order = await open(page, path);
    await leaveRange(page, range);
    await watchFrames(page);
    await watchWrites(page);
    const box = (await listOf(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    let { y, end } = await read(page);
    /** One wheel turn: the page follows it and never gets shorter. */
    const turn = async (step: number) => {
      await page.mouse.wheel(0, step);
      const now = await read(page);
      const reach = Math.min(Math.max(y + step, 0), end);
      expect(Math.abs(now.y - reach)).toBeLessThanOrEqual(ROUNDING);
      expect(now.end).toBeGreaterThanOrEqual(end);
      expect(largeOf(now)).toHaveLength(1);
      ({ y, end } = now);
    };
    // The last scroll event of a turn can come a little after the page moved.
    const frames = () => expect.poll(() => framesOf(page));
    // Turns of one px, as a touchpad sends them, give each card its turn.
    while (y < end - ROUNDING / 2) await turn(1);
    await frames().toEqual(order);
    while (y > 0) await turn(-1);
    const back = [...order, ...order.slice(0, -1).reverse()];
    await frames().toEqual(back);
    // Whole turns go to the end, and the last card opens once and stays open.
    for (let i = 0; i < 3; i += 1) await turn(100);
    await stillness(page);
    const down = (await framesOf(page)).slice(back.length);
    expect(down.at(-1)).toBe(order.at(-1));
    expect(down.indexOf(order.at(-1)!)).toBe(down.length - 1);
    await turn(-100);
    await expect
      .poll(async () => largeOf(await read(page)))
      .toEqual([order[0]]);
    expect(await writesOf(page)).toEqual([]);
  });
}

test.describe("wide and turned windows", () => {
  test.slow();

  for (const { name, from, to } of [
    { name: "a desktop window", from: undefined, to: [1280, 800] },
    { name: "a window made wider", from: [800, 800], to: [1400, 800] },
    { name: "a phone turned on its side", from: [430, 932], to: [932, 430] },
  ]) {
    test(`the whole list takes turns, down and up: ${name}`, async ({
      page,
    }) => {
      const size = ([width, height]: number[]) =>
        page.setViewportSize({ width: width!, height: height! });
      await size(from ?? to);
      const order = await open(page);
      expect(order).toEqual(slugs);
      if (from) {
        await size(to);
        await expect
          .poll(() => listOf(page).evaluate((list) => list.clientWidth))
          .toBe(to[0]);
        await stillness(page);
        expect(largeOf(await read(page))).toEqual([order[0]]);
      }
      await downAndUp(page, order, STEP, 1 / 2, OUTSIDE_WIDE);
    });
  }
});

test("a kind picked on a scrolled page needs no further scroll", async ({
  page,
}) => {
  const scrolled = async (path: string) => {
    const order = await open(page, path);
    await listOf(page).evaluate((list) => {
      list.scrollTop = 360;
    });
    await stillness(page);
    const shot = await read(page);
    expect(shot.y).toBe(360);
    expect(largeOf(shot)).not.toEqual([order[0]]);
    return largeOf(shot);
  };
  const all = await scrolled(LIST);
  const beaches = await scrolled(`${LIST}?kind=beach`);
  // The beaches are in both lists, and most of them keep their size. Clicked
  // by script, so that neither the page nor the mouse moves.
  for (const [chip, large] of [
    ["kind-all", all],
    ["kind-beach", beaches],
    ["kind-all", all],
  ] as const) {
    await page
      .getByTestId(chip)
      .last()
      .evaluate((link) => (link as HTMLElement).click());
    await expect.poll(async () => largeOf(await read(page))).toEqual(large);
    await stillness(page);
    const shot = await read(page);
    expect(shot.y).toBe(360);
    expect(largeOf(shot)).toEqual(large);
  }
});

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

test("a mouse can point through a three-place list with a one-pixel range", async ({
  page,
}) => {
  const order = await open(page, `${LIST}?kind=beach`);
  expect(order).toHaveLength(3);
  await listOf(page).evaluate((list) => {
    const element = list as HTMLElement;
    element.style.flex = "none";
    element.style.height = `${list.scrollHeight - 1}px`;
  });
  await expect
    .poll(() =>
      listOf(page).evaluate((list) => list.scrollHeight - list.clientHeight),
    )
    .toBe(1);
  const middle = order[1]!;
  await page.getByTestId(`place-${middle}`).hover();
  await expect.poll(async () => largeOf(await read(page))).toEqual([middle]);
});

test("a mouse opens the cards of a list that fits by pointing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1300 });
  const order = await open(page, `${LIST}?kind=restaurant`);
  expect((await read(page)).end).toBe(0);
  for (const slug of [order[1]!, order[0]!]) {
    await page.getByTestId(`place-${slug}`).hover();
    await expect.poll(async () => largeOf(await read(page))).toEqual([slug]);
  }
});

test.describe("touchscreen", () => {
  test.use({ hasTouch: true });

  /** One finger on the middle of the list. */
  async function finger(page: Page) {
    const client = await page.context().newCDPSession(page);
    const box = (await listOf(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const send = (
      type: "touchStart" | "touchMove" | "touchEnd",
      y?: number,
      timestamp?: number,
    ) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        timestamp,
        touchPoints: y === undefined ? [] : [{ x, y }],
      });
    return { middle: box.y + box.height / 2, send };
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
        let { y, end } = await read(page);
        while (direction === 1 ? y < end - ROUNDING : y > 0) {
          const from = middle + direction * 100;
          await send("touchStart", from);
          for (let moved = 20; moved <= 200; moved += 20) {
            await send("touchMove", from - direction * moved);
            const now = await read(page);
            // The list only follows the finger, never back or ahead of it.
            expect((now.y - y) * direction).toBeGreaterThanOrEqual(-ROUNDING);
            expect((now.y - y) * direction).toBeLessThanOrEqual(20 + ROUNDING);
            expect(largeOf(now)).toHaveLength(1);
            ({ y, end } = now);
          }
          await send("touchEnd");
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
      expect(await writesOf(page)).toEqual([]);

      const second = page.getByTestId(`place-${order[1]}`);
      await expect(second.locator('[aria-level="3"]')).toHaveCount(1);
      await second.tap();
      await expect(page).toHaveURL(new RegExp(`${LIST}/${order[1]}$`));
    });
  }

  test("one strong flick from the end reaches the top", async ({ page }) => {
    const order = await open(page);
    await toEnd(page, order);
    await watchWrites(page);
    const { middle, send } = await finger(page);
    const start = (await read(page)).y;
    const from = middle - 200;
    // The browser takes the speed at the end from these times; without them
    // it sees a finger that stopped, and no momentum.
    let time = Date.now() / 1000;
    await send("touchStart", from, time);
    for (let moved = 100; moved <= 400; moved += 100) {
      await send("touchMove", from + moved, (time += 0.016));
    }
    await send("touchEnd", undefined, (time += 0.016));
    await stillness(page);
    // Twice as far as the finger went: the momentum did the rest.
    expect(start).toBeGreaterThan(800);
    await expectTop(page, order);
    expect(await writesOf(page)).toEqual([]);
  });
});
