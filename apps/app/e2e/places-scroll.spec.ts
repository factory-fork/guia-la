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

/**
 * Issue #284: the switch itself, frame by frame. The closing and the opening
 * card move on one clock: what one gives, the other takes, so the rest of the
 * page keeps within the limits it has at a switch.
 */

/** One frame of the page while a card opens or closes. */
type Step = {
  /** When the frame was drawn. */
  at: number;
  y: number;
  end: number;
  /** From the top of the page, so the scroll itself does not count. */
  above: number;
  below: number;
  cards: {
    slug: string;
    large: boolean;
    top: number;
    bottom: number;
    /** How wide the photo is drawn. */
    photo: number;
    /** How visible the summary is; null while the card has none. */
    shown: number | null;
  }[];
};

/** Notes every frame of the page until `stepsOf` stops it. */
async function watchMove(page: Page) {
  await listOf(page).evaluate((list) => {
    const steps: Step[] = [];
    let live = true;
    const look = () => {
      const y = list.scrollTop;
      const place = (id: string) =>
        list.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect()
          .top + y;
      steps.push({
        at: performance.now(),
        y,
        end: list.scrollHeight - list.clientHeight,
        above: place("places-search"),
        below: place("save-offline"),
        cards: Array.from(
          list.querySelectorAll<HTMLElement>('[data-testid^="place-"]'),
          (link) => {
            const box = link.parentElement!.getBoundingClientRect();
            const summary = link.querySelector('[data-testid^="summary-"]');
            return {
              slug: link.dataset.testid!.replace("place-", ""),
              large: link.querySelector('[aria-level="2"]') !== null,
              top: box.top + y,
              bottom: box.bottom + y,
              photo: link.querySelector("img")!.getBoundingClientRect().width,
              shown: summary ? Number(getComputedStyle(summary).opacity) : null,
            };
          },
        ),
      });
      if (live) requestAnimationFrame(look);
    };
    Object.assign(window, {
      moveSteps: steps,
      stopMove: () => void (live = false),
    });
    look();
  });
}

const stepsOf = (page: Page) =>
  page.evaluate(() => {
    const own = window as unknown as {
      moveSteps: Step[];
      stopMove: () => void;
    };
    own.stopMove();
    return own.moveSteps;
  });

/** Turns the wheel by `step` until another card is large. */
async function nextCard(page: Page, step: number) {
  const box = (await listOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = largeOf(await read(page));
  for (let turn = 0; turn < 60; turn += 1) {
    await page.mouse.wheel(0, step);
    if (largeOf(await read(page))[0] !== before[0]) return;
  }
  expect(largeOf(await read(page))).not.toEqual(before);
}

/** The frames of one switch: from the last one before it to the last of all. */
function switchFrames(steps: Step[], closing: string): Step[] {
  const first = steps.findIndex(
    (step) => !step.cards.find(({ slug }) => slug === closing)!.large,
  );
  expect(first, "no frame shows the switch").toBeGreaterThan(0);
  return steps.slice(first - 1);
}

const cardIn = (step: Step, slug: string) =>
  step.cards.find(({ slug: own }) => own === slug)!;
const heightIn = (step: Step, slug: string) => {
  const { top, bottom } = cardIn(step, slug);
  return bottom - top;
};

/** One switch, as it has to look in every frame. `grows` is the opening card. */
function expectMovement(steps: Step[], closing: string, opening: string) {
  const run = switchFrames(steps, closing);
  const first = run[0]!;
  const last = run.at(-1)!;
  for (const frame of run) {
    // One card at a time, and the page never gets shorter.
    expect(frame.cards.filter(({ large }) => large)).toHaveLength(1);
    expect(frame.end).toBeGreaterThanOrEqual(first.end - ROUNDING);
  }
  for (const [slug, up] of [
    [closing, false],
    [opening, true],
  ] as const) {
    const own = run.map((frame) => heightIn(frame, slug));
    const [from, to] = [own[0]!, own.at(-1)!];
    expect(Math.abs(from - to), `${slug}: the two layouts`).toBeGreaterThan(
      100,
    );
    // Several sizes between the two layouts, and each step one way only.
    const between = own.filter((height) =>
      up
        ? height > from + ROUNDING && height < to - ROUNDING
        : height < from - ROUNDING && height > to + ROUNDING,
    );
    expect(
      new Set(between).size,
      `${slug}: sizes in between`,
    ).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < own.length; i += 1) {
      expect(
        (own[i]! - own[i - 1]!) * (up ? 1 : -1),
        `${slug}: one way`,
      ).toBeGreaterThanOrEqual(-ROUNDING);
    }
    // The photo goes from its old box to its new one the same way.
    const photo = run.map((frame) => cardIn(frame, slug).photo);
    for (let i = 1; i < photo.length; i += 1) {
      expect(
        (photo[i]! - photo[i - 1]!) * (up ? 1 : -1),
      ).toBeGreaterThanOrEqual(-ROUNDING);
    }
    expect(new Set(photo).size, `${slug}: photo sizes`).toBeGreaterThanOrEqual(
      3,
    );
    // The summary fades in or out.
    const shown = run.flatMap((frame) => {
      const value = cardIn(frame, slug).shown;
      return value === null ? [] : [value];
    });
    expect(
      shown.some((value) => value > 0 && value < 1),
      `${slug}: fade`,
    ).toBe(true);
  }
  expect(cardIn(last, opening).shown).toBe(1);
  // Outside the two cards nothing moves further than at a switch.
  const keeps = (place: (frame: Step) => number) => {
    for (const frame of run) {
      expect(Math.abs(place(frame) - place(first))).toBeLessThanOrEqual(
        OUTSIDE,
      );
      expect(Math.abs(place(frame) - place(last))).toBeLessThanOrEqual(OUTSIDE);
    }
  };
  keeps(({ above }) => above);
  keeps(({ below }) => below);
  for (const { slug } of first.cards) {
    if (slug === closing || slug === opening) continue;
    keeps((frame) => cardIn(frame, slug).top);
    keeps((frame) => cardIn(frame, slug).bottom);
  }
}

test("a switch is one movement, down and up, in every frame", async ({
  page,
}) => {
  const order = await open(page);
  // The same link and image nodes as before: nothing is drawn again.
  await listOf(page).evaluate((list) => {
    for (const node of list.querySelectorAll('[data-testid^="place-"], img')) {
      Object.assign(node, { kept: true });
    }
  });
  await watchMove(page);
  await nextCard(page, SLOW_STEP);
  await stillness(page);
  expectMovement(await stepsOf(page), order[0]!, order[1]!);
  await watchMove(page);
  await nextCard(page, -SLOW_STEP);
  await stillness(page);
  expectMovement(await stepsOf(page), order[1]!, order[0]!);
  const kept = await listOf(page).evaluate(
    (list) =>
      [...list.querySelectorAll('[data-testid^="place-"], img')].filter(
        (node) => !(node as unknown as { kept?: true }).kept,
      ).length,
  );
  expect(kept).toBe(0);
});

test("a fast flick ends with one large card and none half open", async ({
  page,
}) => {
  const order = await open(page);
  const box = (await listOf(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const sizes = async () =>
    (await read(page)).cards.map(({ top, bottom }) => bottom - top);
  const start = await sizes();
  const tallest = Math.max(...start.slice(1)) + ROUNDING;
  for (const [way, large] of [
    [1, order.at(-1)!],
    [-1, order[0]!],
  ] as const) {
    await page.mouse.wheel(0, way * 10_000);
    await stillness(page);
    const settled = await sizes();
    expect(largeOf(await read(page))).toEqual([large]);
    // Some frames later nothing moves any more, and no card stayed half open.
    await page.waitForTimeout(400);
    expect(await sizes()).toEqual(settled);
    for (const [index, height] of settled.entries()) {
      if (order[index] === large) continue;
      // The first card was large at the start, so it has no closed height to
      // compare with. It must be no taller than the tallest closed card.
      if (index === 0) expect(height).toBeLessThanOrEqual(tallest);
      else {
        expect(Math.abs(height - start[index]!)).toBeLessThanOrEqual(ROUNDING);
      }
    }
  }
});

test.describe("reduced motion, frame by frame", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("changes the large card in one step", async ({ page }) => {
    const order = await open(page);
    await watchMove(page);
    await nextCard(page, SLOW_STEP);
    await stillness(page);
    const run = switchFrames(await stepsOf(page), order[0]!);
    for (const slug of [order[0]!, order[1]!]) {
      const own = run.map((frame) => heightIn(frame, slug));
      const [from, to] = [own[0]!, own.at(-1)!];
      expect(Math.abs(from - to)).toBeGreaterThan(100);
      expect(own.filter((height) => height !== from && height !== to)).toEqual(
        [],
      );
    }
  });
});

// This one measures and has no limit: frame times on a shared machine vary too
// much for one. The tests above fail when a switch is not drawn in steps.
test("frame times of one switch with the CPU four times slower", async ({
  page,
}) => {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const order = await open(page);
  await watchMove(page);
  await nextCard(page, SLOW_STEP);
  await stillness(page);
  const run = switchFrames(await stepsOf(page), order[0]!);
  const closed = heightIn(run.at(-1)!, order[0]!);
  const moving = run.filter(
    (frame) => Math.abs(heightIn(frame, order[0]!) - closed) > 0.5,
  );
  const drawn = run.slice(
    run.indexOf(moving[0]!),
    run.indexOf(moving.at(-1)!) + 2,
  );
  const gaps = drawn.slice(1).map((frame, i) => frame.at - drawn[i]!.at);
  const sorted = [...gaps].sort((a, b) => a - b);
  console.log(
    `CPU 4x: one switch drawn in ${gaps.length} frames, ${Math.round(gaps.reduce((sum, gap) => sum + gap, 0))} ms; frame median ${sorted[Math.floor(sorted.length / 2)]!.toFixed(1)} ms, worst ${sorted.at(-1)!.toFixed(1)} ms`,
  );
  expect(largeOf(await read(page))).toEqual([order[1]!]);
});

/**
 * Issue #284, second round: a page a fraction of a pixel wide, and what has
 * to hold while a card is still moving.
 */

/** What a page notes of the movements the browser is asked for. */
type Movements = {
  /** How many times slower each one is than a visitor gets it. */
  times: number;
  /** How many were asked for inside the list since the page opened. */
  started: number;
};

/**
 * Makes every movement `times` as slow as a visitor gets it, and counts the
 * movements asked for. The number is read when a movement starts, so that a
 * key or a resize can land inside one.
 */
async function slowMovements(page: Page, times: number) {
  await page.evaluate((times) => {
    const own = window as unknown as Movements & {
      slowed?: typeof Element.prototype.animate;
    };
    own.times = times;
    if (own.slowed) return;
    own.started = 0;
    const animate = Element.prototype.animate;
    own.slowed = function (
      this: Element,
      frames: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      if (this.closest('[data-testid="places-list"]')) own.started += 1;
      const longer =
        typeof options === "number"
          ? options * own.times
          : {
              ...options,
              duration: Number(options?.duration ?? 0) * own.times,
            };
      return animate.call(this, frames, longer);
    };
    Element.prototype.animate = own.slowed;
  }, times);
}

const started = (page: Page) =>
  page.evaluate(() => (window as unknown as Movements).started);

/** Height of one card's own box, as it is drawn now. */
const heightOf = (page: Page, slug: string) =>
  listOf(page).evaluate((list, slug) => {
    const link = list.querySelector<HTMLElement>(
      `[data-testid="place-${slug}"]`,
    )!;
    return link.parentElement!.getBoundingClientRect().height;
  }, slug);

/** Every frame until no card has changed its size for 20 of them. */
const sizesStill = (page: Page) =>
  listOf(page).evaluate(async (list) => {
    const sizes = () =>
      Array.from(
        list.querySelectorAll<HTMLElement>('[data-testid^="place-"]'),
        (link) => link.parentElement!.getBoundingClientRect().height,
      ).join();
    let last = sizes();
    for (let still = 0; still < 20;) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
      const now = sizes();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  });

test("the whole list takes turns on a page a fraction of a pixel wide", async ({
  page,
}) => {
  test.slow();
  // Wider than the page, so that nothing scrolls sideways.
  await page.setViewportSize({ width: 430, height: 844 });
  // The page is 411.43 px wide from the moment it has a root.
  await page.addInitScript(() => {
    const force = () => {
      document.documentElement.style.width = "411.43px";
    };
    if (document.documentElement) {
      force();
      return;
    }
    new MutationObserver((_, watching) => {
      if (!document.documentElement) return;
      watching.disconnect();
      force();
    }).observe(document, { childList: true });
  });
  const order = await open(page);
  expect(order).toEqual(slugs);
  const widths = await listOf(page).evaluate((list) => {
    const card = list.querySelector<HTMLElement>(
      '[data-testid^="place-"]',
    )!.parentElement!;
    return {
      list: list.getBoundingClientRect().width,
      drawn: card.getBoundingClientRect().width,
      reported: card.offsetWidth,
    };
  });
  // A card is drawn a fraction of a pixel wide. The browser reports it in
  // whole pixels.
  expect(widths.list).toBeCloseTo(411.43, 1);
  expect(widths.drawn).toBeCloseTo(379.43, 1);
  expect(widths.reported).toBe(379);
  await downAndUp(page, order, SLOW_STEP);
});

/** What the page noted about the focus on a card (see the test below). */
type Watching = { focusedAt: number; shown: number[] };

test("Tab onto a card that is still opening ends its movement first", async ({
  page,
}) => {
  test.slow();
  const order = await open(page);
  const list = (await listOf(page).boundingBox())!;
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  // The focus stands on the button before the link of the third card.
  await page.getByTestId("places-search").focus();
  for (let i = 0; (await focused()) !== `favorite-${order[1]}`; i += 1) {
    expect(i).toBeLessThan(40);
    await page.keyboard.press("Tab");
  }
  /** Turns the wheel until `slug` is the large card. */
  const wheelUntil = async (slug: string) => {
    for (let turn = 0; largeOf(await read(page))[0] !== slug; turn += 1) {
      expect(turn).toBeLessThan(120);
      await page.mouse.wheel(0, SLOW_STEP);
    }
  };
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2);
  // The hold of the focused card lets go on the way. The list goes back to
  // its first card and on to the second, at the speed a visitor gets.
  await wheelUntil(order[0]!);
  await wheelUntil(order[1]!);
  await sizesStill(page);
  // From here ten times slower, so that Tab lands while the third card is
  // still opening.
  await slowMovements(page, 10);
  const opening = order[2]!;
  const compact = await heightOf(page, opening);
  await watchMove(page);
  // Notes when the link of the third card gets the focus, and the size of
  // every card the page brings into view.
  await page.evaluate(() => {
    const own = window as unknown as Watching;
    own.focusedAt = Number.NaN;
    own.shown = [];
    const intoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      own.shown.push(this.getBoundingClientRect().height);
      return intoView.apply(this, args);
    };
  });
  await page.getByTestId(`place-${opening}`).evaluate((link) => {
    link.addEventListener("focus", () => {
      (window as unknown as Watching).focusedAt = performance.now();
    });
  });
  await wheelUntil(opening);
  // Tab reaches the card on its way from one layout to the other.
  await expect
    .poll(() => heightOf(page, opening))
    .toBeGreaterThan(compact + 40);
  await page.keyboard.press("Tab");
  await sizesStill(page);
  expect(await focused()).toBe(`place-${opening}`);
  expect(largeOf(await read(page))).toEqual([opening]);
  const steps = await stepsOf(page);
  const last = steps.at(-1)!;
  const watched = await page.evaluate(() => {
    const { focusedAt, shown } = window as unknown as Watching;
    return { focusedAt, shown };
  });
  // The focus came before the last frames were drawn.
  expect(watched.focusedAt).not.toBeNaN();
  const after = steps.filter((step) => step.at >= watched.focusedAt);
  expect(after.length).toBeGreaterThan(0);
  // From the first frame after it, no card is drawn between its two layouts.
  for (const step of after) {
    for (const { slug } of last.cards) {
      const moved = Math.abs(heightIn(step, slug) - heightIn(last, slug));
      expect(moved).toBeLessThanOrEqual(ROUNDING);
    }
  }
  // The page brought the card into view at the size it settles at.
  expect(watched.shown.at(-1)!).toBeCloseTo(heightIn(last, opening), 0);
});

test("another width during a movement ends it, and does not start it again", async ({
  page,
}) => {
  test.slow();
  // A wide window: the cards keep their width when it gets wider still.
  await page.setViewportSize({ width: 800, height: 800 });
  const order = await open(page);
  await slowMovements(page, 10);
  const before = await read(page);
  const closing = order[0]!;
  const tall = before.cards[0]!.bottom - before.cards[0]!.top;
  await watchMove(page);
  await nextCard(page, SLOW_STEP);
  // The first card is part of its way closed when the window gets wider.
  await expect.poll(() => heightOf(page, closing)).toBeLessThan(tall - 100);
  const asked = await started(page);
  expect(asked).toBeGreaterThan(0);
  const mark = await page.evaluate(() => performance.now());
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect
    .poll(() => listOf(page).evaluate((list) => list.clientWidth))
    .toBe(1400);
  await sizesStill(page);
  // The browser is asked for no movement again: the old one is not played a
  // second time. From the resize on, the closing card never gets taller.
  expect(await started(page)).toBe(asked);
  for (const step of (await stepsOf(page)).filter(({ at }) => at >= mark)) {
    expect(heightIn(step, closing)).toBeLessThanOrEqual(tall - 100 + ROUNDING);
  }
  // The card is closed for good, and the list goes on taking turns.
  expect(largeOf(await read(page))).toEqual([order[1]!]);
  await slowMovements(page, 1);
  await wheel(page, -1, STEP, 1 / 2);
  await downAndUp(page, order, STEP, 1 / 2, OUTSIDE_WIDE);
});

test("a screen reader does not read the summary of a card that is closing", async ({
  page,
}) => {
  test.slow();
  const order = await open(page);
  await slowMovements(page, 10);
  await nextCard(page, SLOW_STEP);
  const closing = page.getByTestId(`place-${order[0]}`);
  const opening = page.getByTestId(`place-${order[1]}`);
  const summaryOf = (card: ReturnType<typeof page.getByTestId>) =>
    card.locator('[data-testid^="summary-"]');
  // Both cards keep their summary for the movement.
  await expect(summaryOf(closing)).toHaveCount(1);
  await expect(summaryOf(opening)).toHaveCount(1);
  const closedText = await summaryOf(closing).evaluate(
    (node) => node.textContent ?? "",
  );
  const openText = await summaryOf(opening).evaluate(
    (node) => node.textContent ?? "",
  );
  expect(closedText.length).toBeGreaterThan(20);
  // The summary is read in the name of the link of the card that opens. On
  // the card that closes it is not shown, and so not read either.
  expect(await opening.ariaSnapshot()).toContain(openText);
  expect(await closing.ariaSnapshot()).not.toContain(closedText);
});

test("what is under a name that wraps slides, and does not jump a line", async ({
  page,
}) => {
  test.slow();
  const order = await open(page);
  /** The first card after the first one whose name has two lines closed. */
  const wraps = await listOf(page).evaluate((list) =>
    [
      ...list.querySelectorAll<HTMLElement>('[data-testid^="place-"]'),
    ].findIndex((link, at) => {
      const name = link.querySelector('[role="heading"]')!;
      const line = parseFloat(getComputedStyle(name).lineHeight);
      return at > 0 && name.getBoundingClientRect().height > line * 1.5;
    }),
  );
  expect(wraps).toBeGreaterThan(0);
  const list = (await listOf(page).boundingBox())!;
  await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2);
  const wheelUntil = async (slug: string) => {
    for (let turn = 0; largeOf(await read(page))[0] !== slug; turn += 1) {
      expect(turn).toBeLessThan(200);
      await page.mouse.wheel(0, SLOW_STEP);
    }
  };
  await wheelUntil(order[wraps - 1]!);
  await sizesStill(page);
  // Slower, so that a frame draws a small part of the way.
  await slowMovements(page, 10);
  await page.getByTestId(`place-${order[wraps]}`).evaluate((link) => {
    const own = window as unknown as { under: number[] };
    own.under = [];
    const look = () => {
      const name = link.querySelector('[role="heading"]')!;
      own.under.push(
        name.nextElementSibling!.getBoundingClientRect().top -
          name.getBoundingClientRect().top,
      );
      requestAnimationFrame(look);
    };
    look();
  });
  await wheelUntil(order[wraps]!);
  await sizesStill(page);
  const under = await page.evaluate(
    () => (window as unknown as { under: number[] }).under,
  );
  // Closed the name has two lines and open one, so the badge moves up.
  expect(under[0]! - under.at(-1)!).toBeGreaterThan(15);
  const steps = under.slice(1).map((top, i) => Math.abs(top - under[i]!));
  expect(Math.max(...steps)).toBeLessThan(15);
});
