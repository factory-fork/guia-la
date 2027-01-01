// A press just after a page opens does what it says (issue #287).
//
// Failure class served: a part of the page that arrives late moves the link
// under a visitor's finger, so the press starts on that link and ends on
// another place, and the browser gives the click to neither.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";
import { serve } from "./widget-data";

test.afterEach(logPageOnFailure);

// A loaded machine draws the first answer slowly.
const SLOW = { timeout: 20_000 };

/** Hold every answer of the API until the returned function is called. */
async function holdApi(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/v1/**", async (route) => {
    await released;
    await route.fallback();
  });
  return release;
}

/** Where a link is in the window, once what was drawn is on the screen. */
function topOf(link: Locator): Promise<number> {
  return link.evaluate(async (element) => {
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return Math.round(element.getBoundingClientRect().top);
  });
}

const toMiddle = (link: Locator) =>
  link.evaluate((element) => element.scrollIntoView({ block: "center" }));

for (const [answer, down, shown] of [
  ["come", false, "next-boats"],
  ["fail", true, "river"],
] as const) {
  test(`home: a kind's tile stays in place when the boats ${answer}`, async ({
    page,
  }) => {
    await serve(page, { down });
    const release = await holdApi(page);
    await page.goto("/en");
    const river = page.getByTestId("river");
    await expect(river).toContainText("Looking up the boats", SLOW);
    const tile = page.getByTestId("kind-tile-culture");
    await toMiddle(tile);
    // The end of the boats is still in view above the tile.
    await expect(river).toBeInViewport();
    const before = await topOf(tile);
    release();
    await expect(river).not.toContainText("Looking up the boats", SLOW);
    await expect(page.getByTestId(shown)).toBeAttached(SLOW);
    expect(await topOf(tile)).toBe(before);
  });
}

for (const [visitor, saved] of [
  ["a new visitor", false],
  ["a visitor with a saved copy", true],
] as const) {
  test(`places: the links under the list stay in place for ${visitor} when the save button comes`, async ({
    page,
  }) => {
    await serve(page);
    if (saved) {
      await page.goto("/en/places");
      await page.evaluate(async () => {
        const cache = await caches.open("guia-map-v1");
        const copy = { at: "2027-01-01T12:00:00.000Z" };
        await cache.put("/__saved-for-offline", Response.json(copy));
      });
    }
    // The button waits for the browser's storage: hold it.
    await page.addInitScript(() => {
      const open = CacheStorage.prototype.open;
      const released = new Promise<void>((resolve) =>
        addEventListener("release-storage", () => resolve(), { once: true }),
      );
      CacheStorage.prototype.open = async function (name) {
        await released;
        return open.call(this, name);
      };
    });
    await page.goto("/en/places");
    const list = page.getByTestId("places-list");
    // The app has taken over the page.
    await page.waitForFunction(() =>
      Object.keys(document.getElementById("root") ?? {}).some((key) =>
        key.startsWith("__reactContainer"),
      ),
    );
    const link = list.getByTestId("widget-link-tides");
    await toMiddle(link);
    // Not at the very end of the page: there, a page that gets shorter scrolls
    // back by itself and hides that the link moved.
    await list.evaluate((element) => element.scrollBy(0, -40));
    const before = await topOf(link);
    await expect(page.getByTestId("save-offline")).toHaveCount(0);
    await page.evaluate(() => dispatchEvent(new Event("release-storage")));
    await expect(page.getByTestId("save-offline")).toContainText(
      saved ? "Saved for offline on" : "Keeps the map and photos",
      SLOW,
    );
    expect(await topOf(link)).toBe(before);
  });
}

test("places: the links under the list stay in place in a browser that can't save", async ({
  page,
}) => {
  await serve(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "caches");
  });
  // The page as it was exported, until its scripts may come.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*.js", async (route) => {
    await released;
    await route.fallback();
  });
  await page.goto("/en/places", { waitUntil: "commit" });
  const list = page.getByTestId("places-list");
  const link = list.getByTestId("widget-link-tides");
  await toMiddle(link);
  await list.evaluate((element) => element.scrollBy(0, -40));
  const before = await topOf(link);
  release();
  // Only a page that runs notices that there is nothing to save with.
  await expect(list.getByText("Save for offline")).toHaveCount(0, SLOW);
  await expect(page.getByTestId("save-offline")).toHaveCount(0);
  expect(await topOf(link)).toBe(before);
});
