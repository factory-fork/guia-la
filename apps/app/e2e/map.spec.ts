// The map screen in a real browser. The tile host is never asked: CI must not
// depend on it, so each test answers for it (a plain sea) or refuses.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { placesFor } from "./support";

const catalog = JSON.parse(
  readFileSync(
    join(__dirname, "../../../packages/widgets/places/locales/en.json"),
    "utf8",
  ),
) as {
  widgets: {
    places: Record<
      | "mapTitle"
      | "mapDrawn"
      | "mapRetry"
      | "mapUnavailable"
      | "open"
      | "whereIAm"
      | "whereIAmFound"
      | "youAreHere",
      string
    >;
  };
};
const copy = catalog.widgets.places;
const places = placesFor("en");
const TILES = "https://tiles.openfreemap.org/**";
const SEA = {
  version: 8,
  sources: {},
  layers: [
    { id: "sea", type: "background", paint: { "background-color": "#a8cfe0" } },
  ],
};

/** Page errors, and any request that leaves the site and the tile host. */
function watch(page: Page) {
  const errors: string[] = [];
  const strangers: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (!/^https?:$/.test(protocol)) return;
    if (!["127.0.0.1", "tiles.openfreemap.org"].includes(hostname)) {
      strangers.push(request.url());
    }
  });
  return { errors, strangers };
}

test("every place is a pin that opens its page", async ({ page }) => {
  const { errors, strangers } = watch(page);
  await page.route(TILES, (route) => route.fulfill({ json: SEA }));
  await page.goto("/en/places");
  await page.getByTestId("places-list").getByTestId("map-link").click();
  await expect(
    page.getByRole("heading", { name: copy.mapTitle }),
  ).toBeVisible();

  for (const { content } of places) {
    await expect(
      page.getByRole("button", { name: content.name, exact: true }),
    ).toBeAttached();
  }
  const { slug, content } = places[0]!;
  await page.getByRole("button", { name: content.name, exact: true }).click();
  const card = page.getByTestId("places-map-card");
  await expect(card).toContainText(content.name);
  await card.getByText(copy.open).click();
  await expect(page).toHaveURL(new RegExp(`/en/places/${slug}$`));

  expect(errors).toEqual([]);
  expect(strangers).toEqual([]);
});

test("the drawn island takes the place of a map that cannot load", async ({
  page,
}) => {
  let down = true;
  await page.route(TILES, (route) =>
    down ? route.abort() : route.fulfill({ json: SEA }),
  );
  await page.goto("/en/widgets/places");
  await expect(page.getByText(copy.mapDrawn)).toBeVisible();
  await expect(page.getByTestId("still-map")).toBeVisible();
  const list = page.getByTestId("places-map-list");
  for (const { content } of places) {
    await expect(
      list.getByRole("heading", { name: content.name }),
    ).toBeVisible();
  }
  // The signal is back.
  down = false;
  await page.getByRole("button", { name: copy.mapRetry }).click();
  await expect(
    page.getByRole("button", { name: places[1]!.content.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("still-map")).toHaveCount(0);
});

test("a place's page opens the map on that place, and leads back", async ({
  page,
}) => {
  await page.route(TILES, (route) => route.fulfill({ json: SEA }));
  const { slug, content } = places[1]!;
  await page.goto(`/en/places/${slug}`);
  await page.getByTestId("see-on-map").click();
  await expect(page).toHaveURL(new RegExp(`/widgets/places\\?place=${slug}$`));
  await expect(page.getByTestId("places-map-card")).toContainText(content.name);
  await page.goBack();
  await expect(
    page.getByRole("heading", { level: 1, name: content.name }),
  ).toBeVisible();
});

test("a shared map link opens cleanly and leads back to its place", async ({
  page,
}) => {
  await page.route(TILES, (route) => route.fulfill({ json: SEA }));
  const { errors } = watch(page);
  const { slug, content } = places[1]!;
  await page.goto(`/en/widgets/places?place=${slug}`);
  const back = page.getByTestId("map-back-to-place");
  await expect(back).toContainText(content.name);
  await expect(page.getByTestId("places-map-card")).toContainText(content.name);
  // The exported page holds no link: the browser must not find a page other
  // than the one it was sent.
  expect(errors).toEqual([]);
  await back.click();
  await expect(page).toHaveURL(new RegExp(`/en/places/${slug}$`));
  expect(errors).toEqual([]);
});

test("the visitor's position is marked on the map and the map moves to it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -1.25, longitude: -48.56 });
  await page.route(TILES, (route) => route.fulfill({ json: SEA }));
  await page.goto("/en/widgets/places");
  const button = page.getByRole("button", { name: copy.whereIAm });
  await expect(button).toBeVisible();
  // Closer, and away from the visitor: at first the whole island is in view.
  const canvas = page.locator("canvas.maplibregl-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  for (let step = 0; step < 3; step += 1) {
    await canvas.dblclick({
      position: { x: box.width * 0.8, y: box.height * 0.3 },
    });
    await page.waitForTimeout(600);
  }
  const mark = page.getByLabel(copy.youAreHere);
  // The mark's distance from the middle of the map, in pixels. The message
  // above the map makes it a little shorter, so the map is measured each time.
  const distance = async () => {
    const at = (await mark.boundingBox())!;
    const now = (await canvas.boundingBox())!;
    return Math.hypot(
      at.x + at.width / 2 - now.x - now.width / 2,
      at.y + at.height / 2 - now.y - now.height / 2,
    );
  };
  await button.click();
  await expect(mark).toBeAttached();
  await expect(page.getByText(copy.whereIAmFound)).toBeVisible();
  await expect.poll(distance).toBeLessThan(5);

  // The visitor looks elsewhere, stays where they are and presses again.
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, {
    steps: 6,
  });
  await page.mouse.up();
  await expect.poll(distance).toBeGreaterThan(50);
  await button.click();
  await expect.poll(distance).toBeLessThan(5);
});

test("a browser that cannot draw a map gets the list", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/en/widgets/places");
  await expect(page.getByText(copy.mapUnavailable)).toBeVisible();
  for (const { content } of places) {
    await expect(
      page
        .getByTestId("places-map-list")
        .getByRole("heading", { name: content.name }),
    ).toBeVisible();
  }
});
