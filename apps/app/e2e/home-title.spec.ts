// The name, the temperature and its credit lie over the drawn map.
//
// Failure class served: their empty space takes the taps meant for a pin under
// it, or the credit leaves the name too little room on a small phone.
import { expect, test } from "@playwright/test";

import { logPageOnFailure } from "./support";
import { serve } from "./widget-data";

test.afterEach(logPageOnFailure);

for (const width of [320, 390]) {
  test(`at ${width} px the title with a forecast leaves the map free`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await serve(page);
    await page.goto("/fr");
    await expect(page.getByTestId("weather-pill-source")).toBeVisible({
      timeout: 20_000,
    });
    const found = await page.getByTestId("drawn-map").evaluate((map) => {
      const title = document.querySelector("h1")!;
      const parts = [
        title,
        ...document.querySelectorAll('[data-testid^="weather-pill"]'),
      ];
      const area = map.getBoundingClientRect();
      const blocked: string[] = [];
      for (let y = area.top + 4; y < area.top + 140; y += 8) {
        for (let x = area.left + 4; x < area.right; x += 8) {
          const top = document.elementFromPoint(x, y);
          if (![map, ...parts].some((part) => part.contains(top))) {
            blocked.push(`${Math.round(x)},${Math.round(y)}`);
          }
        }
      }
      const text = document.createRange();
      text.selectNodeContents(title);
      return { blocked, lines: text.getClientRects().length };
    });
    expect(found).toEqual({ blocked: [], lines: 1 });
  });
}
