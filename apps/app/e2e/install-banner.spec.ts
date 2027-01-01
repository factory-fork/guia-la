// The add-to-home-screen popup in the built site (issue #285). The built app
// runs React Compiler, which the unit tests do not, so only this run shows
// whether the popup follows its own state.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { copy, logPageOnFailure } from "./support";

test.afterEach(logPageOnFailure);

const banner = (page: Page) => page.getByTestId("install-banner");
const dismiss = (page: Page) => page.getByTestId("install-banner-dismiss");
const action = (page: Page) => page.getByTestId("install-banner-action");

/** The app records a page only once it has hydrated. */
async function recorded(page: Page, path: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem("guia-la:install-pages:cotijuba"),
      ),
    )
    .toContain(`"${path}"`);
}

/** Change pages the way a visitor does, without loading the site again. */
async function goByBar(
  page: Page,
  item: "today" | "places",
  path: string,
): Promise<void> {
  await page.getByTestId(`bar-${item}`).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await recorded(page, path);
}

async function open(page: Page): Promise<void> {
  await page.goto("/en");
  await recorded(page, "/en");
}

test.describe("Safari on iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    hasTouch: true,
  });

  test("the popup shows on the page where the visit count is reached", async ({
    page,
  }) => {
    await open(page);
    await expect(banner(page)).toHaveCount(0);

    await goByBar(page, "places", "/en/places");

    await expect(banner(page)).toContainText(copy.pwa.installIosBody);
  });

  test("Not now closes the popup at once, and it stays closed", async ({
    page,
  }) => {
    await open(page);
    await goByBar(page, "places", "/en/places");
    // One page more than needed, so this test reaches the button even if the
    // popup is late.
    await goByBar(page, "today", "/en");
    await expect(banner(page)).toBeVisible();

    await dismiss(page).click();

    await expect(banner(page)).toHaveCount(0);
    await goByBar(page, "places", "/en/places");
    await expect(banner(page)).toHaveCount(0);
    await page.reload();
    await goByBar(page, "today", "/en");
    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe("Android", () => {
  /** What Chrome on Android sends when the site may be installed. */
  async function offerInstall(
    page: Page,
    outcome: "accepted" | "dismissed",
  ): Promise<void> {
    await page.evaluate((choice) => {
      const state = window as unknown as { promptCalls: number };
      state.promptCalls = 0;
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
          prompt: () => {
            state.promptCalls += 1;
            return Promise.resolve();
          },
          userChoice: Promise.resolve({ outcome: choice, platform: "web" }),
        }),
      );
    }, outcome);
  }

  const promptCalls = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { promptCalls: number }).promptCalls,
    );

  /** Two pages, the browser's event, then one more page. */
  async function showOffer(
    page: Page,
    outcome: "accepted" | "dismissed",
  ): Promise<void> {
    await open(page);
    await goByBar(page, "places", "/en/places");
    await offerInstall(page, outcome);
    // One page more than needed, so a button test reaches its button even if
    // the popup is late.
    await goByBar(page, "today", "/en");
    await expect(action(page)).toBeVisible();
  }

  test("the popup shows as soon as the browser's event arrives", async ({
    page,
  }) => {
    await open(page);
    await goByBar(page, "places", "/en/places");
    await expect(banner(page)).toHaveCount(0);

    await offerInstall(page, "accepted");

    await expect(banner(page)).toContainText(copy.pwa.installBody);
    await expect(action(page)).toBeVisible();
  });

  test("Not now closes the popup at once", async ({ page }) => {
    await showOffer(page, "accepted");

    await dismiss(page).click();

    await expect(banner(page)).toHaveCount(0);
    expect(await promptCalls(page)).toBe(0);
  });

  test("an early event shows the popup when the second page is counted", async ({
    page,
  }) => {
    await open(page);
    await offerInstall(page, "accepted");
    await expect(banner(page)).toHaveCount(0);

    await goByBar(page, "places", "/en/places");

    await expect(action(page)).toBeVisible();
  });

  test("after Not now, a reload and a new event do not bring the popup back", async ({
    page,
  }) => {
    await open(page);
    await goByBar(page, "places", "/en/places");
    await offerInstall(page, "accepted");
    await dismiss(page).click();
    await expect(banner(page)).toHaveCount(0);

    // Forget the pages, so that the app recording one again shows it is running.
    await page.evaluate(() =>
      localStorage.removeItem("guia-la:install-pages:cotijuba"),
    );
    await page.reload();
    await recorded(page, "/en/places");
    await goByBar(page, "today", "/en");
    await offerInstall(page, "accepted");
    await goByBar(page, "places", "/en/places");

    await expect(banner(page)).toHaveCount(0);
  });

  /** Tab is how a keyboard gets to a button; Enter presses it. */
  async function pressWithKeyboard(page: Page, button: Locator): Promise<void> {
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(banner(page)).toHaveCount(0);
  }

  async function expectFocusOnCurrentLink(page: Page): Promise<void> {
    const link = page.getByTestId("bar-places");
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(link).toBeFocused();
  }

  for (const [layout, viewport] of [
    ["bottom bar", { width: 390, height: 844 }],
    ["header", { width: 1280, height: 800 }],
  ] as const) {
    test.describe(`keyboard, with the links in the ${layout}`, () => {
      test.use({ viewport });

      test("Not now moves focus to the current page's link", async ({
        page,
      }) => {
        await showOffer(page, "accepted");
        await goByBar(page, "places", "/en/places");

        await pressWithKeyboard(page, dismiss(page));

        await expectFocusOnCurrentLink(page);
      });

      test("Add moves focus to the current page's link", async ({ page }) => {
        await showOffer(page, "accepted");
        await goByBar(page, "places", "/en/places");

        await pressWithKeyboard(page, action(page));

        await expectFocusOnCurrentLink(page);
        expect(await promptCalls(page)).toBe(1);
      });
    });
  }

  test("on a page without a link of its own, focus moves to the first link", async ({
    page,
  }) => {
    await showOffer(page, "accepted");
    await goByBar(page, "places", "/en/places");
    await page.goto("/en/privacy");
    await recorded(page, "/en/privacy");
    await offerInstall(page, "accepted");

    await pressWithKeyboard(page, dismiss(page));

    await expect(page.locator('[data-testid^="bar-"]').first()).toBeFocused();
  });

  test("a popup closed by the app being installed leaves focus alone", async ({
    page,
  }) => {
    await showOffer(page, "accepted");
    await dismiss(page).focus();

    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));

    await expect(banner(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(
      "BODY",
    );
  });

  for (const outcome of ["accepted", "dismissed"] as const) {
    test(`Add asks the browser once and closes the popup (${outcome})`, async ({
      page,
    }) => {
      await showOffer(page, outcome);

      await action(page).click();

      await expect(banner(page)).toHaveCount(0);
      expect(await promptCalls(page)).toBe(1);
    });
  }
});
