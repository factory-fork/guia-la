// The website keeps its light colors on a phone set to dark mode (issue #297).
//
// Failure class served: a page that is exported in light colors and gets its
// later parts in dark-mode ones, so that text is pale on a light page.
import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";
import { serve } from "./widget-data";

test.afterEach(logPageOnFailure);

// A loaded machine draws the first answer slowly.
test.setTimeout(90_000);
const SLOW = { timeout: 20_000 };

const PAGES = {
  home: { path: "/pt-BR", ready: "next-boats" },
  // The save button comes last, once the browser's storage is known.
  places: { path: "/pt-BR/places", ready: "save-offline" },
  boats: { path: "/pt-BR/widgets/transport", ready: "next-row" },
  tides: { path: "/pt-BR/widgets/tides", ready: "next-tide-row" },
  weather: { path: "/pt-BR/weather", ready: "weather-days" },
  mototaxi: {
    path: "/pt-BR/widgets/local-services",
    ready: "local-service-condutor-e",
  },
} as const;

/** Every text on the page, with its color and the color painted behind it. */
function paintedTexts(page: Page) {
  return page.evaluate(() => {
    const clear = "rgba(0, 0, 0, 0)";
    return [...document.querySelectorAll("body *")]
      .filter((node) =>
        [...node.childNodes].some(
          (child) => child.nodeType === 3 && child.textContent?.trim(),
        ),
      )
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        let up: Element | null = node;
        while (up && getComputedStyle(up).backgroundColor === clear) {
          up = up.parentElement;
        }
        return {
          text: node.textContent?.trim(),
          color: getComputedStyle(node).color,
          behind: up ? getComputedStyle(up).backgroundColor : clear,
        };
      });
  });
}

/** The texts of a page that has stopped changing. */
async function settledTexts(
  page: Page,
  { path, ready }: (typeof PAGES)[keyof typeof PAGES],
  colorScheme: "light" | "dark",
) {
  await page.emulateMedia({ colorScheme });
  await page.goto(path);
  await expect(page.getByTestId(ready).first()).toBeVisible(SLOW);
  await page.waitForLoadState("networkidle");
  let texts = await paintedTexts(page);
  await expect(async () => {
    const before = texts;
    await page.waitForTimeout(500);
    texts = await paintedTexts(page);
    expect(texts).toEqual(before);
  }).toPass(SLOW);
  return texts;
}

for (const [name, target] of Object.entries(PAGES)) {
  test(`${name}: a phone in dark mode gets the same colors`, async ({
    page,
  }) => {
    await serve(page);
    const light = await settledTexts(page, target, "light");
    expect(light.length).toBeGreaterThan(5);
    expect(await settledTexts(page, target, "dark")).toEqual(light);
  });
}
