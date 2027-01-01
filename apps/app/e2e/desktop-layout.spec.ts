import { expect, test, type Page } from "@playwright/test";

import { serveWeather } from "./support";

/**
 * The wide layout (issue #286), on the built site. Failure classes served: a
 * sideways scroll, a "wide" page that is still the phone column, lines too
 * long to read, Tab going another way than the eye, a page that jumps when
 * its JavaScript starts, and a phone look that changed with the rest.
 */
const HOME = "/en";
const PLACE = "/en/places/praia-da-ponta-norte";
const WIDTHS = [390, 768, 1024, 1440, 1920];
const HEIGHT = 900;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function open(page: Page, path: string, width: number, height = HEIGHT) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

async function box(page: Page, testId: string): Promise<Box> {
  const found = await page.getByTestId(testId).first().boundingBox();
  if (!found) throw new Error(`${testId} has no box`);
  return found;
}

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;

/** Noon in Belém today: late in the evening the day has no tide left to show. */
const NOON = new Date().setUTCHours(15, 0, 0, 0);

/** The next boats and the server's time, made at noon, for a run with no API. */
async function serveBoats(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOON);
  const HOUR = 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const meta = () => ({
    destination: "cotijuba",
    locale: "en",
    fallback: false,
    generated_at: iso(NOON),
    source: "d1",
    valid_until: null,
    cache: "public-short",
  });
  await page.context().route("**/v1/**", (route) => {
    const now = NOON;
    const sail = (hours: number, from: string, to: string) => {
      const at = now + hours * HOUR;
      return {
        schedule_id: `${from}-${hours}`,
        route_from: from,
        route_to: to,
        operator: "Synthetic",
        // Asked with provenance, the app takes no departure without it.
        source: "Synthetic",
        source_url: "https://example.invalid/boats",
        checked_at: iso(now),
        license: "CC0 1.0",
        departs_at: iso(at),
        local_date: iso(at - 3 * HOUR).slice(0, 10),
        local_time: iso(at - 3 * HOUR).slice(11, 16),
        day: "today",
      };
    };
    const boats = route.request().url().includes("/boats/next");
    const data = boats
      ? {
          data_available: true,
          timezone: "America/Belem",
          local_date: iso(now - 3 * HOUR).slice(0, 10),
          next_service_date: null,
          departures: [
            sail(1, "Cotijuba", "Icoaraci"),
            sail(2, "Icoaraci", "Cotijuba"),
            sail(5, "Cotijuba", "Icoaraci"),
          ],
        }
      : // The server's time comes from the envelope of the build answer.
        { commit: "e2e", builtAt: "unknown", migrationHash: "unknown" };
    return route.fulfill({ json: { data, meta: meta() } });
  });
  // Added last, so it is asked first.
  await serveWeather(page, undefined, NOON);
}

/** No page and no scrolling part of it is wider than the window. */
async function sidewaysScroll(page: Page, scroller: string) {
  return page.evaluate((testId) => {
    const root = document.documentElement;
    const part = document.querySelector(`[data-testid="${testId}"]`)!;
    return Math.max(
      root.scrollWidth - root.clientWidth,
      part.scrollWidth - part.clientWidth,
    );
  }, scroller);
}

test.describe("no sideways scroll", () => {
  for (const width of WIDTHS) {
    test(`at ${width} px`, async ({ page }) => {
      await serveBoats(page);
      for (const [path, scroller] of [
        [HOME, "home"],
        [PLACE, "place-page"],
      ] as const) {
        await open(page, path, width);
        expect(await sidewaysScroll(page, scroller), path).toBeLessThanOrEqual(
          0,
        );
      }
    });
  }
});

// Measured on the build before this change, at 390 x 844, without an API.
const PHONE: Record<string, Record<string, number[]>> = {
  [HOME]: {
    "drawn-map": [0, 52, 390, 534],
    "pin-praia-da-ponta-norte": [27, 241, 120, 83],
    river: [0, 586, 390, 220],
    "explore-kinds": [0, 806, 390, 306],
    "kind-tile-beach": [16, 872, 175, 54],
    "kind-tile-restaurant": [199, 872, 175, 54],
    "kind-tile-service": [16, 1058, 184, 54],
    "starter-praia-da-ponta-norte": [16, 1178, 232, 304],
    "starter-praia-do-vento-leste": [260, 1178, 232, 304],
  },
  [PLACE]: {
    "page-back": [16, 68, 44, 44],
    "kind-badge-beach": [16, 361, 78, 26],
    "section-about": [16, 459, 358, 120],
    "section-how-to-get-there": [16, 603, 358, 86],
    "section-offers": [16, 713, 358, 64],
    "section-tips": [16, 801, 358, 62],
    "see-on-map": [16, 887, 168, 44],
    "place-favorite": [16, 939, 358, 44],
    "place-on-map": [16, 1049, 358, 200],
    nearby: [16, 1301, 358, 176],
  },
};

/** One line of a name of a place nearby, in px. */
const LINE = 18;

test("at 390 px the phone boxes are the ones of before", async ({ page }) => {
  for (const [path, boxes] of Object.entries(PHONE)) {
    await open(page, path, 390, 844);
    for (const [id, expected] of Object.entries(boxes)) {
      const b = await box(page, id);
      // These two share their rows with the directions button, so the width of
      // its letters on this system decides where each row breaks, as on main.
      // The rows are checked as a whole below.
      const flows = id === "see-on-map" || id === "place-favorite";
      const part = ([x, y, width, height]: number[]) =>
        flows ? [y, height] : [x, y, width, height];
      // A name of a place nearby may need more lines. Only the lines that its
      // letters really take are allowed for, not the height of its box.
      const more =
        id === "nearby"
          ? Math.max(
              ...(await page
                .getByTestId(id)
                .locator("a > div:last-child")
                .evaluateAll((names) =>
                  names.map((name) => {
                    const text = document.createRange();
                    text.selectNodeContents(name);
                    const tops = [...text.getClientRects()].map((r) => r.top);
                    return new Set(tops.map(Math.round)).size - 1;
                  }),
                )),
            )
          : 0;
      expect(
        part([b.x, b.y, b.width, b.height - more * LINE].map(Math.round)),
        `${path} ${id}`,
      ).toEqual(part(expected));
    }
  }
  // The place's three buttons: each row goes from edge to edge, 8 px between.
  const rows = new Map<number, { x: number; right: number }[]>();
  for (const id of ["see-on-map", "directions", "place-favorite"]) {
    const b = await box(page, id);
    const y = Math.round(b.y);
    rows.set(y, [...(rows.get(y) ?? []), { x: b.x, right: right(b) }]);
  }
  expect(rows.size).toBe(2);
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    expect(row[0]!.x).toBeCloseTo(16, 0);
    expect(row.at(-1)!.right).toBeCloseTo(374, 0);
    for (const [i, next] of row.slice(1).entries())
      expect(next.x - row[i]!.right).toBeCloseTo(8, 0);
  }
});

test("home at 1440 x 900: the drawing, boats and weather show together", async ({
  page,
}) => {
  await serveBoats(page);
  await open(page, HOME, 1440);
  await expect(page.getByTestId("next-boats")).toBeVisible();
  const map = await box(page, "drawn-map");
  for (const id of ["next-boats", "river-strip", "weather-card"]) {
    const part = await box(page, id);
    expect(part.x, id).toBeGreaterThanOrEqual(right(map));
    expect(bottom(part), id).toBeLessThanOrEqual(HEIGHT);
  }
  expect(bottom(map)).toBeLessThanOrEqual(HEIGHT);
  expect(map.width / map.height).toBeCloseTo(390 / 534, 2);
  const title = await page.locator("h1").boundingBox();
  expect(title!.x).toBeGreaterThanOrEqual(map.x);
  expect(right(title!)).toBeLessThanOrEqual(right(map));
  expect(title!.y).toBeLessThan(map.y + 100);

  const kinds = await box(page, "explore-kinds");
  expect(kinds.y).toBeGreaterThanOrEqual(bottom(map));
  expect(kinds.width).toBeGreaterThan(1100);
  const tiles = await Promise.all(
    ["beach", "restaurant", "stay", "trail"].map((kind) =>
      box(page, `kind-tile-${kind}`),
    ),
  );
  expect(new Set(tiles.map((tile) => tile.y)).size).toBe(1);
  const cards = await Promise.all(
    ["praia-da-ponta-norte", "praia-do-vento-leste", "praia-das-garcas"].map(
      (slug) => box(page, `starter-${slug}`),
    ),
  );
  expect(new Set(cards.map((card) => card.y)).size).toBe(1);
  const last = await box(page, "starter-pousada-casa-do-cais");
  expect(right(last)).toBeLessThanOrEqual(1440);
});

test("home at 1024 px: the boats are beside the drawing", async ({ page }) => {
  await serveBoats(page);
  await open(page, HOME, 1024);
  const map = await box(page, "drawn-map");
  expect((await box(page, "river")).x).toBeGreaterThanOrEqual(right(map));
  expect((await box(page, "weather-card")).x).toBeGreaterThanOrEqual(
    right(map),
  );
});

test("a place from 1024 px: the picture beside the text, and it stays", async ({
  page,
}) => {
  for (const width of [1024, 1440, 1920]) {
    await open(page, PLACE, width);
    const cover = await box(page, "place-cover");
    for (const id of ["section-about", "see-on-map", "place-on-map"]) {
      expect((await box(page, id)).x, `${width} ${id}`).toBeGreaterThanOrEqual(
        right(cover),
      );
    }
    const back = await box(page, "page-back");
    expect(back.x).toBeGreaterThanOrEqual(cover.x);
    expect(right(back)).toBeLessThanOrEqual(right(cover));
  }
  await open(page, PLACE, 1440);
  await page.getByTestId("nearby").scrollIntoViewIfNeeded();
  expect(
    await page.getByTestId("place-page").evaluate((node) => node.scrollTop),
  ).toBeGreaterThan(0);
  const stays = await box(page, "place-cover");
  expect(stays.y).toBeGreaterThanOrEqual(52);
  expect(bottom(stays)).toBeLessThanOrEqual(HEIGHT);
});

test("from 768 px a place's picture is round on all four corners", async ({
  page,
}) => {
  for (const width of [768, 1024]) {
    await open(page, PLACE, width);
    const radii = await page
      .getByTestId("place-cover")
      // The picture is after the back button's own icon.
      .locator("img")
      .last()
      .evaluate((img) => {
        const style = getComputedStyle(img);
        return [
          style.borderTopLeftRadius,
          style.borderTopRightRadius,
          style.borderBottomRightRadius,
          style.borderBottomLeftRadius,
        ];
      });
    expect(radii, `${width}`).toEqual(["28px", "28px", "28px", "28px"]);
  }
});

test("running text and pages keep to their widths", async ({ page }) => {
  for (const width of WIDTHS) {
    await open(page, PLACE, width);
    for (const id of ["section-about", "section-tips"]) {
      expect((await box(page, id)).width, `${width} ${id}`).toBeLessThanOrEqual(
        640,
      );
    }
    await open(page, HOME, width);
    const kinds = await box(page, "explore-kinds");
    expect(kinds.width, `${width}`).toBeLessThanOrEqual(1200);
    expect(Math.abs(kinds.x - (width - right(kinds)))).toBeLessThanOrEqual(1);
  }
});

/**
 * Where Tab goes, in the page's own coordinates. It may go down, or right
 * along a line, or up only into a column further right.
 */
async function tabStops(page: Page) {
  const stops: (Box & { name: string })[] = [];
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const node = document.activeElement as HTMLElement | null;
      if (!node || node === document.body || node.dataset.seen) return null;
      node.dataset.seen = "true";
      const rect = node.getBoundingClientRect();
      let scrolled = 0;
      let across = 0;
      for (let up = node.parentElement; up; up = up.parentElement) {
        scrolled += up.scrollTop;
        across += up.scrollLeft;
      }
      return {
        name: node.dataset.testid ?? node.textContent!.slice(0, 40),
        x: rect.x + across,
        y: rect.y + scrolled,
        width: rect.width,
        height: rect.height,
      };
    });
    if (!stop) break;
    stops.push(stop);
  }
  return stops;
}

test("Tab goes the way the page reads", async ({ page }) => {
  // Six page loads and a key press for every stop.
  test.slow();
  await serveBoats(page);
  for (const path of [HOME, PLACE]) {
    for (const width of [768, 1024, 1440]) {
      await open(page, path, width);
      const stops = await tabStops(page);
      expect(stops.length).toBeGreaterThan(10);
      stops.slice(1).forEach((next, i) => {
        const last = stops[i]!;
        const further = next.x >= right(last) - 1;
        const above = bottom(next) <= last.y + 1;
        const leftward = right(next) <= last.x + 1 && next.y <= last.y + 1;
        expect(
          (above && !further) || leftward,
          `${path} at ${width}: ${last.name} then ${next.name}`,
        ).toBe(false);
      });
    }
  }
});

test("the focus ring shows", async ({ page }) => {
  await open(page, HOME, 1440);
  await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!);
    return [style.outlineStyle, style.outlineWidth];
  });
  expect(ring).toEqual(["solid", "3px"]);
});

test("at 1440 px the page with JavaScript is where it was without", async ({
  browser,
  baseURL,
}) => {
  const parts = {
    [HOME]: [
      "drawn-map",
      "explore-kinds",
      "kind-tile-beach",
      "starter-praia-da-ponta-norte",
    ],
    [PLACE]: [
      "place-cover",
      "page-back",
      "section-about",
      "see-on-map",
      "place-on-map",
    ],
  };
  const measure = async (javaScriptEnabled: boolean) => {
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled,
      viewport: { width: 1440, height: HEIGHT },
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    const out: Record<string, Box> = {};
    for (const [path, ids] of Object.entries(parts)) {
      await open(page, path, 1440);
      for (const id of ids) out[`${path} ${id}`] = await box(page, id);
      out[`${path} h1`] = (await page.locator("h1").boundingBox())!;
      if (path === HOME) {
        // What is in the river may change; where it starts may not.
        const river = await box(page, "river");
        out[`${path} river`] = { ...river, height: 0 };
      }
    }
    await context.close();
    return out;
  };
  const without = await measure(false);
  const withIt = await measure(true);
  for (const [name, before] of Object.entries(without)) {
    for (const side of ["x", "y", "width", "height"] as const) {
      expect(
        Math.abs(withIt[name]![side] - before[side]),
        `${name} ${side}`,
      ).toBeLessThanOrEqual(2);
    }
  }
});
