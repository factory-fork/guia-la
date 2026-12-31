// What the review of the wide layout found (issue #286), on the built site.
//
// Failure classes served: a focus ring nobody can see, a page whose parts
// change width when the forecast arrives, a link that does not answer a
// mouse, a phone detail left on a computer, and gaps that do not apply.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { copy, logPageOnFailure } from "./support";
import { serve } from "./widget-data";

test.afterEach(logPageOnFailure);

// A loaded machine draws the first answer slowly.
test.setTimeout(90_000);
const SLOW = { timeout: 20_000 };

const HOME = "/en";
const PLACE = "/en/places/praia-da-ponta-norte";
const WEATHER_ROUTE = "**/v1/destinations/*/weather";

async function open(page: Page, path: string, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

async function box(found: Locator) {
  const at = await found.boundingBox();
  if (!at) throw new Error("no box");
  return at;
}

/** The focus ring's color and the color painted behind it. */
async function ring(page: Page, found: Locator) {
  // After a key press, focus() shows the ring as Tab would.
  await page.keyboard.press("Tab");
  await found.focus();
  return found.evaluate((node) => {
    const style = getComputedStyle(node);
    let up = node.parentElement;
    while (up && getComputedStyle(up).backgroundColor === "rgba(0, 0, 0, 0)") {
      up = up.parentElement;
    }
    return {
      style: style.outlineStyle,
      color: style.outlineColor,
      behind: up ? getComputedStyle(up).backgroundColor : "rgb(255, 255, 255)",
    };
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the focus ring shows in the header and its menu, ${scheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await serve(page);
    await open(page, HOME);
    const header = page.getByTestId("site-header");
    const inHeader = await ring(
      page,
      header.getByTestId("top-nav").getByTestId("bar-places"),
    );
    expect(inHeader.style).toBe("solid");
    expect(inHeader.color).not.toBe(inHeader.behind);

    await header.getByTestId("language-link").click();
    const inMenu = await ring(
      page,
      header.getByTestId("language-option-pt-BR"),
    );
    expect(inMenu.style).toBe("solid");
    expect(inMenu.color).not.toBe(inMenu.behind);
  });
}

/** The river's width once the forecast is on the page. */
async function riverWithForecast(page: Page) {
  await serve(page);
  await open(page, HOME, 1366, 650);
  await expect(page.getByTestId("weather-card")).toBeVisible(SLOW);
  return (await box(page.getByTestId("river"))).width;
}

/** Keeps the forecast back until the returned function is called. */
async function holdForecast(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Added after serve(), so it is asked first.
  await page.context().route(WEATHER_ROUTE, async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}

test("home: a late forecast does not change the river's width", async ({
  page,
}) => {
  await serve(page);
  const release = await holdForecast(page);
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto(HOME);
  await expect(page.getByTestId("next-boats")).toBeVisible(SLOW);
  const before = (await box(page.getByTestId("river"))).width;
  await expect(page.getByTestId("weather-card")).toHaveCount(0);
  release();
  await expect(page.getByTestId("weather-card")).toBeVisible(SLOW);
  expect((await box(page.getByTestId("river"))).width).toBe(before);
});

test("home: a failed forecast keeps its place beside the river", async ({
  page,
}) => {
  const expected = await riverWithForecast(page);
  await page
    .context()
    .route(WEATHER_ROUTE, (route) => route.fulfill({ status: 500, body: "" }));
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("next-boats")).toBeVisible(SLOW);
  await expect(page.getByTestId("weather-card")).toHaveCount(0);
  expect((await box(page.getByTestId("river"))).width).toBe(expected);
});

test("home: without JavaScript the river already has that width", async ({
  page,
  browser,
  baseURL,
}) => {
  const expected = await riverWithForecast(page);
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 1366, height: 650 },
    serviceWorkers: "block",
  });
  const still = await context.newPage();
  await still.goto(HOME);
  expect((await box(still.getByTestId("river"))).width).toBe(expected);
  await context.close();
});

test("home on a phone: no forecast, no empty box", async ({ page }) => {
  await serve(page);
  await holdForecast(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(HOME);
  await expect(page.getByTestId("next-boats")).toBeVisible(SLOW);
  const river = await box(page.getByTestId("river"));
  const kinds = await box(page.getByTestId("explore-kinds"));
  expect(kinds.y).toBe(river.y + river.height);
});

test("weather: the sky keeps its width when the forecast arrives", async ({
  page,
}) => {
  await serve(page);
  const release = await holdForecast(page);
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto("/en/weather");
  const sky = page.getByTestId("weather-sky");
  await expect(sky).toBeVisible(SLOW);
  // Hydrated: the header's links come with JavaScript.
  await expect(page.getByTestId("top-nav")).toBeVisible(SLOW);
  const before = (await box(sky)).width;
  release();
  await expect(page.getByTestId("weather-days")).toBeVisible(SLOW);
  expect((await box(sky)).width).toBe(before);
});

test("home at 768 px: the boats are beside the drawing", async ({ page }) => {
  await serve(page);
  await open(page, HOME, 768);
  const map = await box(page.getByTestId("drawn-map"));
  const river = await box(page.getByTestId("river"));
  expect(river.x).toBeGreaterThanOrEqual(map.x + map.width);
  expect(river.y).toBeLessThan(map.y + map.height);
});

/** A mouse over it changes how it looks. */
async function answers(page: Page, found: Locator, name: string) {
  await expect(found, name).toBeVisible(SLOW);
  const look = () =>
    found.evaluate((node) => {
      const style = getComputedStyle(node);
      return `${style.filter} ${style.opacity}`;
    });
  await found.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const before = await look();
  await found.hover();
  expect(await look(), name).not.toBe(before);
}

test("home and a place's page answer a mouse", async ({ page }) => {
  await serve(page);
  await open(page, HOME);
  await answers(page, page.getByTestId("pin-praia-da-ponta-norte"), "pin");
  await answers(
    page,
    page
      .getByTestId("weather-card")
      .getByRole("link", { name: copy.weather.see }),
    "see the weather",
  );
  await answers(
    page,
    page.getByRole("link", { name: copy.privacy.title }),
    "footer link",
  );
  await open(page, PLACE);
  await answers(page, page.getByTestId("page-back"), "back");
  await answers(page, page.getByTestId("dot-praia-da-ponta-norte"), "map dot");
});

test("boats and moto-taxi answer a mouse", async ({ page }) => {
  await serve(page);
  await open(page, "/en/widgets/transport");
  await answers(page, page.getByTestId("gone"), "boats gone");
  await answers(
    page,
    page.getByTestId("tab-r-0123456789abcdef"),
    "boats route",
  );
  await open(page, "/en/widgets/local-services");
  await answers(page, page.getByTestId("tab-all"), "moto-taxi tab");
});

/** The painted things that end where the page's drawing ends. */
async function lips(page: Page) {
  return page.getByTestId("page-hero").evaluate((hero) => {
    const end = hero.getBoundingClientRect().bottom;
    return [...hero.querySelectorAll("*")].filter((node) => {
      const at = node.getBoundingClientRect();
      return (
        at.height > 0 &&
        getComputedStyle(node).backgroundColor !== "rgba(0, 0, 0, 0)" &&
        Math.abs(at.bottom - end) < 1
      );
    }).length;
  });
}

test("moto-taxi: the phone's lip is not on the drawing from 768 px", async ({
  page,
}) => {
  await serve(page);
  await open(page, "/en/widgets/local-services", 390, 844);
  expect(await lips(page)).toBe(1);
  for (const width of [768, 1440]) {
    await open(page, "/en/widgets/local-services", width);
    expect(await lips(page), `${width}`).toBe(0);
  }
});

test("home at 1440 px: 16 px between places across, 24 down", async ({
  page,
}) => {
  await serve(page);
  await open(page, HOME);
  const cards = await page
    .locator('[data-testid^="starter-"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect),
    );
  const top = cards.filter((card) => card.y === cards[0]!.y);
  expect(top.length).toBeGreaterThan(1);
  expect(Math.round(top[1]!.x - top[0]!.right)).toBe(16);
  const below = cards[top.length];
  expect(below).toBeDefined();
  const end = Math.max(...top.map((card) => card.bottom));
  expect(Math.round(below!.y - end)).toBe(24);
});
