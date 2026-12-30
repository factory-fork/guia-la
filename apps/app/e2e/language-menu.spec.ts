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
  // Desktop width, short window: the navigation wraps onto a second row and
  // pushes the language button below the header's first row.
  await page.setViewportSize({ width: 768, height: 400 });
  await page.goto("/en/places?kind=stay");
  await page.addStyleTag({
    content:
      '[data-testid="top-nav"] * { font-size: 28px !important; line-height: 36px !important; }',
  });
  await page.getByTestId("language-link").click();
  const menu = page.getByTestId("language-menu");
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(400);
});
