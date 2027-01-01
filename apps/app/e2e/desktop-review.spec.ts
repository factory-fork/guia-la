// What the review of the wide layout found (issue #286), on the built site.
//
// Failure classes served: a focus ring nobody can see, a page whose parts
// change width when the forecast arrives, a link that does not answer a
// mouse, a phone detail left on a computer, and gaps that do not apply.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { copy, logPageOnFailure } from "./support";
import { drivers, serve } from "./widget-data";

test.afterEach(logPageOnFailure);

// A loaded machine draws the first answer slowly.
test.setTimeout(90_000);
const SLOW = { timeout: 20_000 };

const HOME = "/en";
const LIST = "/en/places";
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

/**
 * How many pixels of the focus ring something cuts off. The ring is drawn by
 * the focused link or by the card around it.
 */
async function cutRing(page: Page, found: Locator) {
  await found.scrollIntoViewIfNeeded();
  await page.keyboard.press("Tab");
  await found.focus();
  // A card that grows has settled.
  await page.waitForTimeout(600);
  return found.evaluate((node) => {
    let drawn: Element | null = node;
    while (drawn && getComputedStyle(drawn).outlineStyle !== "solid")
      drawn = drawn.parentElement;
    if (!drawn) return Infinity;
    const style = getComputedStyle(drawn);
    const out =
      parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const at = drawn.getBoundingClientRect();
    let cut = 0;
    for (let up = drawn.parentElement; up; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      const edge = up.getBoundingClientRect();
      if (overflowX !== "visible")
        cut = Math.max(
          cut,
          edge.left - at.left + out,
          at.right + out - edge.right,
        );
      if (overflowY !== "visible")
        cut = Math.max(
          cut,
          edge.top - at.top + out,
          at.bottom + out - edge.bottom,
        );
    }
    return Math.round(cut);
  });
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`nothing cuts off a focus ring at ${width} px`, async ({ page }) => {
    await serve(page);
    await open(page, LIST, width, height);
    for (const id of [
      "filter-favorites",
      "kind-all",
      "place-praia-do-vento-leste",
    ]) {
      expect(await cutRing(page, page.getByTestId(id)), id).toBe(0);
    }
    await open(page, HOME, width, height);
    const starter = page.locator('[data-testid^="starter-"]').first();
    expect(await cutRing(page, starter), "starter").toBe(0);
  });
}

test("nothing cuts off the ring of a dot at the map's edge", async ({
  page,
}) => {
  await open(page, LIST, 1024);
  const dots = page.locator('[data-testid^="dot-"][href]');
  await expect(dots.first()).toBeVisible();
  for (const dot of await dots.all()) expect(await cutRing(page, dot)).toBe(0);
});

test("a ring shows on a light page when the system is dark", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const [path, id] of [
    [LIST, "kind-beach"],
    [HOME, "kind-tile-beach"],
  ] as const) {
    await open(page, path);
    await page.keyboard.press("Tab");
    await page.getByTestId(id).focus();
    const best = await page.getByTestId(id).evaluate((node) => {
      const light = (color: string) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((part) => Number(part) / 255)
          .map((c) =>
            c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
          );
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      let up = node.parentElement!;
      while (getComputedStyle(up).backgroundColor === "rgba(0, 0, 0, 0)")
        up = up.parentElement!;
      const behind = light(getComputedStyle(up).backgroundColor);
      const style = getComputedStyle(node);
      const shadow = /rgba?\([^)]*\)/.exec(style.boxShadow)?.[0];
      return Math.max(
        ...[style.outlineColor, ...(shadow ? [shadow] : [])].map((color) => {
          const [low, high] = [light(color), behind].sort((a, b) => a - b);
          return (high! + 0.05) / (low! + 0.05);
        }),
      );
    });
    expect(best, id).toBeGreaterThanOrEqual(3);
  }
});

test("a short list starts where its map does", async ({ page }) => {
  for (const path of [
    LIST,
    `${LIST}?kind=trail`,
    `${LIST}?kind=restaurant`,
    `${LIST}?saved=1`,
  ]) {
    await open(page, path);
    const map = await box(page.getByTestId("still-map"));
    const list = await box(
      page.getByTestId("places-list").locator('[data-card="list"]'),
    );
    expect(Math.abs(list.y - map.y), path).toBeLessThan(2);
  }
});

test("the street map's credit is clear of its round corner", async ({
  page,
}) => {
  await page.route(/openfreemap/, (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  );
  await open(page, "/en/widgets/places");
  const canvas = page.locator("canvas.maplibregl-canvas");
  await expect(canvas).toBeVisible(SLOW);
  const map = await box(page.locator('[role="region"]:has(canvas)'));
  const credit = await box(page.locator(".maplibregl-ctrl-attrib"));
  expect(credit.x + credit.width).toBeLessThanOrEqual(map.x + map.width - 16);
});

test("a chip answers a mouse", async ({ page }) => {
  await open(page, LIST);
  for (const id of ["filter-favorites", "kind-beach"])
    await answers(page, page.getByTestId(id), id);
});

test("a card that loses focus lets go of its pin", async ({ page }) => {
  await open(page, LIST);
  const dot = page.getByTestId("dot-praia-do-vento-leste");
  // It becomes a link once the code runs: before that no card answers.
  await expect(dot).toHaveAttribute("href", /./);
  const pin = dot.locator("> *");
  const size = async () => (await box(pin)).width;
  const plain = await size();
  await page.getByTestId("favorite-praia-do-vento-leste").focus();
  await expect.poll(size).toBeGreaterThan(plain);
  await page.getByTestId("places-search").focus();
  await page.getByTestId("places-list").evaluate((list) => list.scrollTo(0, 0));
  await expect.poll(size).toBe(plain);
});

test("a pointed card keeps its pin when the focus leaves it", async ({
  page,
}) => {
  await open(page, LIST);
  const dot = page.getByTestId("dot-praia-do-vento-leste");
  await expect(dot).toHaveAttribute("href", /./);
  const size = async () => (await box(dot.locator("> *"))).width;
  const plain = await size();
  const heart = page.getByTestId("favorite-praia-do-vento-leste");
  await heart.hover();
  await heart.focus();
  await expect.poll(size).toBeGreaterThan(plain);
  await page.getByTestId("places-search").focus();
  // The pin would have faded by now.
  await page.waitForTimeout(500);
  expect(await size()).toBeGreaterThan(plain);
});

test("the switch and the links of the places and privacy pages answer a mouse", async ({
  page,
}) => {
  await open(page, LIST);
  await answers(page, page.getByTestId("map-link"), "map");
  await answers(page, page.getByTestId("widget-link-tides"), "tides");
  await open(page, "/en/privacy");
  await answers(
    page,
    page.getByRole("link", { name: copy.common.backToList }),
    "back to the list",
  );
});

test("moto-taxi: one driver's card fills its column", async ({ page }) => {
  await serve(page, { drivers: drivers.slice(0, 1) });
  await open(page, "/en/widgets/local-services");
  const card = await box(page.getByTestId(`local-service-${drivers[0]!.slug}`));
  expect(card.width).toBeGreaterThan(600);
});

test("home: the forecast card cuts no temperature off", async ({ page }) => {
  await serve(page);
  for (const [width, height] of [
    [1000, 768],
    [1024, 768],
    [1100, 900],
    [1152, 1366],
    [1440, 900],
  ] as const) {
    await open(page, HOME, width, height);
    const card = page.getByTestId("weather-card");
    await expect(card).toBeVisible(SLOW);
    const cut = await card.evaluate((node) =>
      [...node.querySelectorAll("*")]
        .filter((part) => part.scrollWidth > part.clientWidth + 1)
        .filter((part) => getComputedStyle(part).textOverflow === "ellipsis")
        .map((part) => part.textContent),
    );
    expect(cut, `${width} x ${height}`).toEqual([]);
  }
});

test("a card that leaves the list takes its pin's light with it", async ({
  page,
}) => {
  await open(page, LIST);
  const dot = page.getByTestId("dot-praia-do-vento-leste");
  await expect(dot).toHaveAttribute("href", /./);
  const size = async () => (await box(dot.locator("> *"))).width;
  const plain = await size();
  await page.getByTestId("favorite-praia-do-vento-leste").click();
  await page.getByTestId("filter-favorites").click();
  // Off the list with the mouse and the focus on it.
  await page.getByTestId("favorite-praia-do-vento-leste").click();
  await expect(dot).toHaveCount(0);
  await page.getByTestId("filter-favorites").click();
  await page.mouse.move(0, 0);
  await expect(dot).toBeVisible();
  await expect.poll(size).toBe(plain);
});

test("moto-taxi: the one driver of a kind fills the column too", async ({
  page,
}) => {
  await serve(page, { drivers: drivers.slice(0, 2) });
  await open(page, "/en/widgets/local-services");
  await page.getByTestId("tab-moto").click();
  const card = page.getByTestId(`local-service-${drivers[0]!.slug}`);
  await expect.poll(async () => (await box(card)).width).toBeGreaterThan(600);
});

test("a mouse on a dot opens its own place, not its neighbor's", async ({
  page,
}) => {
  await open(page, LIST, 1024);
  const dots = page.locator('[data-testid^="dot-"][href]');
  await expect(dots.first()).toBeVisible();
  const wrong = await dots.evaluateAll((links) => {
    const at = links.map((link) => {
      const dot = link.firstElementChild!.getBoundingClientRect();
      return {
        id: link.getAttribute("data-testid"),
        x: dot.x + dot.width / 2,
        y: dot.y + dot.height / 2,
        r: dot.width / 2,
      };
    });
    const found: string[] = [];
    let near = 0;
    for (const one of at) {
      // Around a dot with free space, all 44 px are its target.
      if (
        at.every((o) => o === one || Math.hypot(o.x - one.x, o.y - one.y) > 60)
      ) {
        const beside = document.elementFromPoint(one.x + 20, one.y);
        if (beside?.closest("a")?.getAttribute("data-testid") !== one.id)
          found.push(`${one.id} is small`);
      }
      for (const other of at) {
        const far = Math.hypot(other.x - one.x, other.y - one.y);
        // Dots drawn over each other have no edge of their own there.
        if (one === other || far < one.r + other.r) continue;
        const part = (one.r - 1) / far;
        if (far < one.r + 22) near += 1;
        const hit = document
          .elementFromPoint(
            one.x + (other.x - one.x) * part,
            one.y + (other.y - one.y) * part,
          )
          ?.closest('[data-testid^="dot-"]');
        if (hit?.getAttribute("data-testid") !== one.id)
          found.push(`${one.id} towards ${other.id}`);
      }
    }
    // Two dots so close that the target of one reaches the other.
    if (near === 0) found.push("no near dots: this measured nothing");
    return found;
  });
  expect(wrong).toEqual([]);
});

test("a place's card answers a mouse", async ({ page }) => {
  await open(page, LIST);
  await answers(page, page.getByTestId("place-praia-do-vento-leste"), "card");
});

for (const low of [480, 590]) {
  test(`the map stays whole beside the list at ${low} px of height`, async ({
    page,
  }) => {
    await open(page, LIST, 1440, low);
    const map = page.getByTestId("still-map");
    const before = (await box(map)).y;
    await page.mouse.move(400, 400);
    await page.mouse.wheel(0, 700);
    await expect
      .poll(async () => (await box(map)).y)
      .toBeLessThan(before - 200);
    const { y, height } = await box(map);
    expect(y).toBeGreaterThanOrEqual(52);
    expect(y + height).toBeLessThanOrEqual(low);
  });
}

test("a street map that fails keeps its drawing on the page", async ({
  page,
}) => {
  await page.route(/openfreemap/, (route) => route.abort());
  await open(page, "/en/widgets/places");
  const failed = page.getByTestId("places-map-list");
  await expect(failed).toBeVisible(SLOW);
  const drawing = await box(failed.getByTestId("still-map"));
  expect(drawing.x + drawing.width).toBeLessThanOrEqual(1304);
});

test("home: with no forecast to wait for, the river takes its place", async ({
  page,
}) => {
  await serve(page, { noForecast: true });
  await open(page, HOME);
  await expect(page.getByTestId("next-boats")).toBeVisible(SLOW);
  await expect
    .poll(async () => (await box(page.getByTestId("river"))).width)
    .toBeGreaterThan(500);
});

for (const count of [1, 2]) {
  test(`moto-taxi: ${count} of them beside the drawing`, async ({ page }) => {
    await serve(page, { drivers: drivers.slice(0, count) });
    await open(page, "/en/widgets/local-services");
    const hero = await box(page.getByTestId("page-hero"));
    const last = await box(
      page.getByTestId(`local-service-${drivers[count - 1]!.slug}`),
    );
    expect(last.x).toBeGreaterThan(hero.x + hero.width);
    expect(last.y).toBeLessThan(hero.y + hero.height);
  });
}
