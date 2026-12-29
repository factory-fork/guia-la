import { expect, test } from "@playwright/test";

import { copy, placesFor } from "./support";

/** JavaScript disabled: the raw HTML alone must carry the journey. */

const en = placesFor("en");

test("home: title and every locale link in raw HTML", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(copy.meta.homeTitle);
  for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
    await expect(page.locator(`a[href="/${locale}"]`)).toHaveCount(1);
  }
});

test("a language's home: the drawn map, places and the main links in raw HTML", async ({
  page,
}) => {
  await page.goto("/en");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(
    page.getByRole("img", { name: copy.home.map.split(" {{")[0] }),
  ).toBeVisible();
  const bar = page.getByRole("navigation", { name: copy.nav.label });
  for (const path of [
    "/en",
    "/en/places",
    "/en/widgets/transport",
    "/en/widgets/local-services",
  ]) {
    await expect(bar.locator(`a[href="${path}"]`)).toHaveCount(1);
  }
  await expect(
    page.locator(`[data-testid="starter-${en[0].slug}"]`),
  ).toContainText(en[0].content.name);
});

test("list: every place name and detail link in raw HTML", async ({ page }) => {
  await page.goto("/en/places");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  for (const place of en) {
    await expect(
      page.locator(`a[href="/en/places/${place.slug}"]`),
    ).toHaveCount(1);
    await expect(page.locator("body")).toContainText(place.content.name);
  }
});

test("detail: name and summary in raw HTML", async ({ page }) => {
  const first = en[0];
  await page.goto(`/en/places/${first.slug}`);
  await expect(page.locator("h1")).toHaveText(first.content.name);
  await expect(page.locator("body")).toContainText(first.content.summary);
});
