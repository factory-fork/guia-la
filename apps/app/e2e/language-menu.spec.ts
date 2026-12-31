import { expect, test } from "@playwright/test";

// A phone on its side, and a desktop window at 400% zoom: the six languages
// are taller than the page. The page itself never scrolls (its body hides the
// overflow), so the menu has to.
for (const viewport of [
  { width: 640, height: 280 },
  { width: 320, height: 256 },
]) {
  test(`every language can be reached at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/en/places?kind=stay");
    const trigger = page.getByTestId("language-link");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await page.getByTestId("language-option-en").hover();
    await page.mouse.wheel(0, 600);
    // Checked before the click, which would scroll by script where no
    // visitor can.
    const last = page.getByTestId("language-option-de");
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(page).toHaveURL(/\/de\/places\?kind=stay$/);
  });
}

test("the menu stays in the window when large text wraps the header", async ({
  page,
}) => {
  // Desktop width, short window: the navigation wraps onto more rows and the
  // language button moves down with it. At this height even the one-row
  // estimate leaves less room than the six options need.
  const viewport = { width: 768, height: 320 };
  await page.setViewportSize(viewport);
  await page.goto("/en/places?kind=stay");
  await page.addStyleTag({
    content:
      '[data-testid="top-nav"] * { font-size: 44px !important; line-height: 52px !important; }',
  });
  const trigger = page.getByTestId("language-link");
  const nav = page.getByTestId("top-nav");
  // The header really wrapped: the button, centred on the taller navigation,
  // sits below the navigation's first row.
  await expect
    .poll(async () => {
      const button = await trigger.boundingBox();
      const navigation = await nav.boundingBox();
      return button && navigation ? button.y - navigation.y : 0;
    })
    .toBeGreaterThan(8);
  await trigger.click();
  const menu = page.getByTestId("language-menu");
  await expect(menu).toBeVisible();
  // It starts below the button, wherever the wrapped header put it.
  const button = (await trigger.boundingBox())!;
  const top = (await menu.boundingBox())!.y;
  expect(top).toBeGreaterThanOrEqual(button.y + button.height);
  // The cap lands after a measurement in a timer: poll, don't read once.
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      return box ? box.y + box.height : null;
    })
    .toBeLessThanOrEqual(viewport.height);
});
