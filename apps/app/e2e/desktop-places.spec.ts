import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";

/**
 * The places list and its map on wide screens (issue #286). Failure classes
 * served: a list stretched across a wide window, a map that does not follow
 * the list or does not fit the window, a page that jumps when its JavaScript
 * starts, chips scrolling sideways, lines too long to read, and a phone that
 * looks different from before.
 */
const LIST = "/en/places";
const MAP = "/en/widgets/places";
const WIDE = [768, 1024, 1440];
const HEIGHT = 900;
/** The windows a computer's page has to fit. */
const LOW = [
  { width: 1280, height: 800 },
  { width: 1024, height: 600 },
];

test.afterEach(logPageOnFailure);

async function open(page: Page, path: string, width: number, height = HEIGHT) {
  await page.setViewportSize({ width, height });
  // The tiles are another site: these tests need the page, not the streets.
  await page.route(/openfreemap/, (route) => route.abort());
  await page.goto(path);
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
}

const list = (page: Page) => page.getByTestId("places-list");

/** The box of every card, from the top of the list. */
const cards = (page: Page) =>
  list(page).evaluate((root) =>
    Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[data-testid^="place-"][href*="/places/"]',
      ),
      (link) => {
        const box = link.parentElement!.getBoundingClientRect();
        return {
          x: Math.round(box.x),
          y: Math.round(box.y + root.scrollTop),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      },
    ),
  );

/** The slug of the featured card: the one whose name is a level 2 heading. */
const featured = (page: Page) =>
  list(page).evaluate((root) =>
    root
      .querySelector('a[data-testid^="place-"]:has([aria-level="2"])')!
      .getAttribute("data-testid")!
      .replace("place-", ""),
  );

/** The slugs of the pins drawn larger than the smallest. */
const litPins = (page: Page) =>
  page.getByTestId("still-map").evaluate((map) => {
    const pins = Array.from(
      map.querySelectorAll('[data-testid^="dot-"]'),
      (dot) => ({
        slug: dot.getAttribute("data-testid")!.replace("dot-", ""),
        width: dot.firstElementChild!.getBoundingClientRect().width,
      }),
    );
    const plain = Math.min(...pins.map(({ width }) => width));
    return pins.filter(({ width }) => width > plain).map(({ slug }) => slug);
  });

const sideways = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

for (const width of WIDE) {
  test(`the list is one column of a text's width at ${width} px`, async ({
    page,
  }) => {
    await open(page, LIST, width);
    const all = await cards(page);
    expect(all.length).toBeGreaterThan(5);
    // One under the other.
    for (let i = 1; i < all.length; i += 1) {
      expect(all[i]!.y).toBeGreaterThanOrEqual(
        all[i - 1]!.y + all[i - 1]!.height,
      );
    }
    for (const card of all) expect(card.width).toBeLessThanOrEqual(640);
    expect(all[0]!.width).toBeGreaterThan(560);
    if (width < 1024) {
      expect(Math.abs(all[0]!.x + all[0]!.width / 2 - width / 2)).toBeLessThan(
        2,
      );
    }
    expect(await sideways(page)).toBe(0);
  });

  test(`search and kinds wrap inside the page at ${width} px`, async ({
    page,
  }) => {
    for (const path of [LIST, MAP]) {
      await open(page, path, width);
      const last = page.getByTestId("kind-service").last();
      const box = (await last.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      const search = (await page
        .getByTestId("places-search")
        .last()
        .boundingBox())!;
      expect(search.width).toBeGreaterThan(Math.min(width, 1200) - 40);
      expect(search.width).toBeLessThanOrEqual(1200);
      expect(await sideways(page)).toBe(0);
      // A chip stays one line high beside chips that wrapped.
      const chip = (await page
        .getByTestId("filter-favorites")
        .last()
        .boundingBox())!;
      expect(chip.height).toBe(box.height);
    }
  });
}

for (const width of [1024, 1440]) {
  test(`the drawn map stays beside the list at ${width} px`, async ({
    page,
  }) => {
    await open(page, LIST, width);
    const map = page.getByTestId("still-map");
    await expect(map).toBeVisible();
    const all = await cards(page);
    const start = (await map.boundingBox())!;
    expect(start.x).toBeGreaterThanOrEqual(
      Math.max(...all.map((card) => card.x + card.width)),
    );
    await list(page).evaluate((root) => void (root.scrollTop = 900));
    await expect
      // Under the header, where the list begins.
      .poll(
        async () =>
          (await map.boundingBox())!.y - (await list(page).boundingBox())!.y,
      )
      .toBeLessThan(40);
    // Round, as the cards beside it.
    await expect(map.locator("> div").first()).toHaveCSS(
      "border-top-left-radius",
      "28px",
    );
  });
}

for (const { width, height } of LOW) {
  test(`the map and the featured card fit a ${width} by ${height} window`, async ({
    page,
  }) => {
    await open(page, LIST, width, height);
    await list(page).evaluate((root) => void (root.scrollTop = 900));
    const map = page.getByTestId("still-map");
    await expect
      .poll(async () => {
        const box = (await map.boundingBox())!;
        return box.y >= 0 && box.y + box.height <= height;
      })
      .toBe(true);
    const card = page.locator('a[data-testid^="place-"]:has([aria-level="2"])');
    expect((await card.boundingBox())!.height).toBeLessThan(height - 52);
  });
}

test("the map lights the featured place as the list scrolls", async ({
  page,
}) => {
  await open(page, LIST, 1440);
  const first = await featured(page);
  await expect.poll(() => litPins(page)).toEqual([first]);
  const box = (await list(page).boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 600);
  for (let turn = 0; turn < 8; turn += 1) await page.mouse.wheel(0, 200);
  await expect.poll(() => featured(page)).not.toBe(first);
  // Read together each time: the page still scrolls when the first one changes.
  await expect
    .poll(async () => {
      const [lit, large] = [await litPins(page), await featured(page)];
      return lit.length === 1 && lit[0] === large;
    })
    .toBe(true);
  const pin = page.getByTestId(`dot-${await featured(page)}`);
  await expect(pin).toHaveAttribute("href", /\/en\/places\//);
});

test("each place is one link for a keyboard and a screen reader", async ({
  page,
}) => {
  await open(page, LIST, 1440);
  const dots = page.locator('[data-testid^="dot-"][href]');
  await expect(dots.first()).toBeVisible();
  const read = await list(page)
    .getByRole("link")
    .evaluateAll((links) =>
      links
        .map((link) => link.getAttribute("href")!)
        .filter((href) => /\/places\/[^/]+$/.test(href)),
    );
  expect(read.length).toBeGreaterThan(0);
  expect(read.length).toBe(new Set(read).size);
  // The cards say it all; the dots repeat them for a mouse or a finger.
  for (const dot of await dots.all())
    await expect(dot).toHaveAttribute("tabindex", "-1");
  await dots.last().click();
  await expect(page).toHaveURL(/\/en\/places\/[^/]+$/);
});

test("a pointed card's pin is lit as well as the featured one", async ({
  page,
}) => {
  await open(page, LIST, 1440);
  const first = await featured(page);
  await expect.poll(() => litPins(page)).toEqual([first]);
  // The dots become links once the code runs: before that no card answers.
  await expect(page.getByTestId(`dot-${first}`)).toHaveAttribute("href", /./);
  await page.getByTestId("place-praia-do-vento-leste").hover();
  await expect
    .poll(async () => (await litPins(page)).sort())
    .toEqual([first, "praia-do-vento-leste"].sort());
});

test("with no map beside it the list is centered alone", async ({ page }) => {
  await open(page, LIST, 1440);
  const map = page.getByTestId("still-map");
  await expect(map).toBeVisible();
  // The dots become links once the code runs, and code that starts after the
  // map is taken away would draw it again.
  await expect(map.locator('[data-testid^="dot-"]').first()).toHaveAttribute(
    "href",
    /./,
  );
  // As where the destination has no drawing.
  await map.evaluate((drawn) => drawn.closest('[data-map="aside"]')!.remove());
  const card = (await cards(page))[0]!;
  expect(Math.abs(card.x + card.width / 2 - 720)).toBeLessThan(2);
});

test("every row of kinds starts at the left at 768 px", async ({ page }) => {
  await open(page, LIST, 768);
  const chips = await page
    .locator(
      '[data-testid^="kind-"][role="radio"], [data-testid="filter-favorites"]',
    )
    .evaluateAll((found) =>
      found.map((chip) => {
        const { x, y } = chip.getBoundingClientRect();
        return { x: Math.round(x), y: Math.round(y) };
      }),
    );
  const rows = new Map<number, number>();
  for (const { x, y } of chips) rows.set(y, Math.min(x, rows.get(y) ?? x));
  expect(rows.size).toBeGreaterThan(1);
  expect(new Set(rows.values()).size).toBe(1);
});

for (const [motion, duration] of [
  ["no-preference", "0.2s"],
  ["reduce", "0s"],
] as const) {
  test(`a pin changes with motion set to ${motion} in ${duration}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await open(page, LIST, 1440);
    await expect(page.locator('[data-testid^="dot-"] > div').first()).toHaveCSS(
      "transition-duration",
      duration,
    );
  });
}

test("below 1024 px there is no map beside the list", async ({ page }) => {
  for (const width of [390, 768]) {
    await open(page, LIST, width);
    await expect(page.getByTestId("still-map")).toBeHidden();
  }
});

test("the exported page is already right before its code runs", async ({
  browser,
  baseURL,
  page,
}) => {
  await open(page, LIST, 1440);
  const run = await cards(page);
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 1440, height: HEIGHT },
  });
  try {
    const still = await context.newPage();
    await still.goto(LIST);
    expect(await cards(still)).toEqual(run);
    await expect(still.getByTestId("still-map")).toBeVisible();
    expect(run[0]!.width).toBeLessThanOrEqual(640);
  } finally {
    await context.close();
  }
});

test("on a phone the list is as it was", async ({ page }) => {
  await open(page, LIST, 390, 844);
  await expect(page.getByTestId("place-praia-do-vento-leste")).toBeVisible();
  const all = await cards(page);
  // Boxes read from the build before this change.
  expect(all[0]).toMatchObject({ x: 16, width: 358, height: 434 });
  expect(all[1]).toMatchObject({ x: 24, width: 342, height: 117 });
  // A compact card holds no summary.
  await expect(page.getByTestId("summary-praia-do-vento-leste")).toHaveCount(0);
  await expect(page.getByTestId("still-map")).toBeHidden();
});

test("a list with nothing to show reads well on a wide screen", async ({
  page,
}) => {
  await open(page, `${LIST}?saved=1`, 1440);
  const clear = page.getByRole("button", { name: "Show all the places" });
  await expect(clear).toBeVisible();
  // As wide as its words, like the button under it.
  expect((await clear.boundingBox())!.width).toBeLessThanOrEqual(360);
  const save = (await page.getByTestId("save-offline").boundingBox())!;
  expect(save.width).toBeLessThanOrEqual(640);
  expect(await sideways(page)).toBe(0);
});

test("a street map that fails puts its drawing beside the list", async ({
  page,
}) => {
  await open(page, MAP, 1440);
  const failed = page.getByTestId("places-map-list");
  await expect(failed).toBeVisible({ timeout: 20_000 });
  const drawing = (await failed.getByTestId("still-map").boundingBox())!;
  const first = (await failed
    .getByRole("heading", { level: 2 })
    .first()
    .boundingBox())!;
  expect(drawing.x).toBeGreaterThan(first.x + 300);
  expect(Math.abs(drawing.y - first.y)).toBeLessThan(40);
});

test("the map page keeps to the page's width", async ({ page }) => {
  await open(page, MAP, 1440);
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  expect(title.x).toBeGreaterThanOrEqual(120);
  const region = (await page.getByRole("region").first().boundingBox())!;
  expect(region.x).toBeGreaterThanOrEqual(120);
  expect(region.width).toBeLessThanOrEqual(1200);
  expect(await sideways(page)).toBe(0);
});

test("the street map fills its box, under its pins", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  // A map with no tiles: one color is enough to measure it.
  await page.route(/openfreemap/, (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "sea",
            type: "background",
            paint: { "background-color": "#a0c4ff" },
          },
        ],
      },
    }),
  );
  await page.goto(MAP);
  const canvas = page.locator("canvas.maplibregl-canvas");
  await expect(canvas).toBeVisible();
  const box = (await page
    .locator('[role="region"]:has(canvas)')
    .boundingBox())!;
  const drawn = (await canvas.boundingBox())!;
  // The pins are placed from the box's corner, so the drawing starts there.
  expect(Math.abs(drawn.x - box.x)).toBeLessThan(1);
  expect(Math.abs(drawn.y - box.y)).toBeLessThan(1);
  expect(Math.abs(drawn.width - box.width)).toBeLessThan(1);
});

test("the privacy page keeps its lines short enough to read", async ({
  page,
}) => {
  await open(page, "/en/privacy", 1440);
  for (const heading of await page.getByRole("heading").all()) {
    const box = (await heading.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(640);
    expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThanOrEqual(2);
  }
});
