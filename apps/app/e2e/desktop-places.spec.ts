import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";

/**
 * The places list and its map on wide screens (issue #286). Failure classes
 * served: a "wide" list that is still one column, cards that look different
 * from one another, a page that moves as it scrolls, a page that jumps when
 * its JavaScript starts, chips scrolling sideways, lines too long to read, and
 * a phone that looks or sounds different from before.
 */
const LIST = "/en/places";
const MAP = "/en/widgets/places";
const WIDE = [768, 1024, 1440];
const HEIGHT = 900;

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

/** Every card: its box, its photo's, the size of its name and its summary. */
const cards = (page: Page) =>
  list(page).evaluate((root) => {
    const round = (value: number) => Math.round(value);
    return Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[data-testid^="place-"][href*="/places/"]',
      ),
      (link) => {
        const card = link.parentElement!.getBoundingClientRect();
        const photo = link.querySelector("img")!.getBoundingClientRect();
        const name = link.querySelector('[role="heading"]')!;
        const nameBox = name.getBoundingClientRect();
        return {
          x: round(card.x),
          y: round(card.y + root.scrollTop),
          width: round(card.width),
          height: round(card.height),
          photo: {
            top: round(photo.y - card.y),
            left: round(photo.x - card.x),
            width: round(photo.width),
            height: round(photo.height),
          },
          nameBelow: nameBox.y >= photo.y + photo.height,
          nameSize: getComputedStyle(name).fontSize,
          text: link.innerText,
        };
      },
    );
  });

const sideways = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

for (const width of WIDE) {
  test(`the list is a grid of cards laid out alike at ${width} px`, async ({
    page,
  }) => {
    await open(page, LIST, width);
    const all = await cards(page);
    expect(all.length).toBeGreaterThan(5);
    const columns = new Set(all.map(({ x }) => x));
    expect(columns.size).toBeGreaterThanOrEqual(2);
    for (const card of all) {
      expect(card.photo.top).toBe(0);
      expect(card.photo.left).toBe(0);
      expect(card.photo.width).toBe(card.width);
      expect(card.photo.height).toBe(Math.round((card.width * 3) / 4));
      expect(card.nameBelow).toBe(true);
      expect(card.nameSize).toBe(all[0]!.nameSize);
      // Name, kind and summary are three lines at the least.
      expect(card.text.split("\n").filter(Boolean).length).toBeGreaterThan(2);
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

test("on a wide screen scrolling and pointing change no card", async ({
  page,
}) => {
  await open(page, LIST, 1440);
  const before = await cards(page);
  expect(new Set(before.map(({ x }) => x)).size).toBeGreaterThanOrEqual(2);
  const box = (await list(page).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 600);
  for (let turn = 0; turn < 6; turn += 1) await page.mouse.wheel(0, 300);
  await expect
    .poll(() => list(page).evaluate((root) => root.scrollTop))
    .toBeGreaterThan(300);
  await page.waitForTimeout(600);
  expect(await cards(page)).toEqual(before);
});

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
    const stuck = (await map.boundingBox())!;
    expect(stuck.y).toBeGreaterThanOrEqual(0);
    expect(stuck.y + stuck.height).toBeLessThanOrEqual(HEIGHT);
  });
}

test("pointing at a card lights its dot on the map", async ({ page }) => {
  await open(page, LIST, 1440);
  const dot = page.getByTestId("dot-praia-do-vento-leste");
  await expect(dot).toHaveAttribute("href", "/en/places/praia-do-vento-leste");
  const size = async () => (await dot.locator("> div").boundingBox())!.width;
  const plain = await size();
  await page.getByTestId("place-praia-do-vento-leste").hover();
  await expect.poll(size).toBeGreaterThan(plain);
});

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
    const exported = await cards(still);
    expect(exported).toEqual(run);
    // Cards side by side: fewer rows than cards.
    expect(new Set(exported.map(({ y }) => y)).size).toBeLessThan(
      exported.length,
    );
  } finally {
    await context.close();
  }
});

test("on a phone the list is as it was, to see and to hear", async ({
  page,
}) => {
  await open(page, LIST, 390, 844);
  await expect(page.getByTestId("place-praia-do-vento-leste")).toBeVisible();
  const all = await cards(page);
  // Boxes read from the build before this change.
  expect(all[0]).toMatchObject({ x: 16, width: 358, height: 434 });
  expect(all[0]!.photo.height).toBe(260);
  expect(all[1]).toMatchObject({ x: 24, width: 342, height: 117 });
  const compact = page.getByTestId("place-praia-do-vento-leste");
  // Its summary is in the page for wide screens, and nothing to a phone.
  const summary = compact.locator('[data-card="summary"]');
  await expect(summary).toHaveCount(1);
  await expect(summary).toBeHidden();
  const said = await compact.ariaSnapshot();
  expect(said).not.toContain((await summary.textContent())!.slice(0, 30));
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

test("the map page keeps to the page's width", async ({ page }) => {
  await open(page, MAP, 1440);
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  expect(title.x).toBeGreaterThanOrEqual(120);
  const region = (await page.getByRole("region").first().boundingBox())!;
  expect(region.x).toBeGreaterThanOrEqual(120);
  expect(region.width).toBeLessThanOrEqual(1200);
  expect(await sideways(page)).toBe(0);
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
