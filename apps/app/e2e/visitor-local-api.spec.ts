// The whole Cotijuba visit against the real API (spec mvp-cotijuba 7 and 8):
// language, places, boats, tides and the moto-taxi directory, reached by the
// links a visitor taps, never by typed addresses. It runs with the boats spec
// in the local-API project (playwright.e2e.config.ts), which records video;
// each step also attaches a named full-page picture to the report.
//
// The last journey is the launch state: no tide table has been licensed yet,
// so the API answers without a series and the screen has to say so.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

test.afterEach(logPageOnFailure);

const CONTROL = "/__e2e/local-api";
type Words = "en" | "pt-BR";

interface WidgetCopy {
  title: string;
  schedules: { heading: string };
  detail: { heading: string };
  high: string;
  low: string;
  call: string;
  noContact: string;
  noFallback: string;
  unavailable: { no_series: string };
  weather: { link: string };
}

/** A catalog of the app or of a widget; the copy is never retyped here. */
function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(__dirname, path), "utf8"));
}
function widgetCopy(widget: string, locale: Words): WidgetCopy {
  const catalog = readJson(
    `../../../packages/widgets/${widget}/locales/${locale}.json`,
  ) as { widgets: Record<string, WidgetCopy> };
  const copy = catalog.widgets[widget];
  if (copy === undefined) throw new Error(`no copy for ${widget}`);
  return copy;
}
function appCopy(locale: Words) {
  return readJson(`../src/i18n/locales/${locale}.json`) as {
    common: { back: string; backToList: string };
    home: { boatsLoading: string; boatsError: string };
    weather: { see: string; source: string; nextDays: string };
  };
}

async function picture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: "image/png" });
}

/** Tap a widget's link on the places list, by the name a visitor reads. */
async function open(page: Page, widget: string, locale: Words) {
  const list = page.getByTestId("places-list").last();
  const link = list.getByTestId(`widget-link-${widget}`);
  await expect(link).toHaveText(widgetCopy(widget, locale).title);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/widgets/${widget}$`));
}

async function backToPlaces(page: Page, locale: Words) {
  await page.getByTestId("bar-places").click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/places$`));
  await expect(page.getByTestId("places-list").last()).toBeVisible();
}

for (const locale of ["en", "pt-BR"] as const) {
  test(`the whole visit in ${locale}: places, boats, tides and moto-taxi`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.log(`page error: ${error.message}`);
    });
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto("/");
    await picture(page, info, "01-language");
    await page.locator(`a[href="/${locale}"]`).click();
    // The home page's times come from the real API.
    await expect(page.getByTestId("river")).toBeVisible();
    await expect(page.getByText(appCopy(locale).home.boatsLoading)).toHaveCount(
      0,
    );
    await expect(page.getByText(appCopy(locale).home.boatsError)).toHaveCount(
      0,
    );
    await picture(page, info, "01-home");
    await page.getByTestId("bar-places").click();
    const [first] = placesFor(locale);
    if (first === undefined) throw new Error("no place in the fixtures");
    await expect(page.getByTestId("places-list")).toContainText(
      first.content.name,
    );
    await picture(page, info, "02-places");
    await page
      .getByTestId("places-list")
      .locator(`a[href="/${locale}/places/${first.slug}"]`)
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: first.content.name }),
    ).toBeVisible();
    await picture(page, info, "03-place");
    await page.getByText(appCopy(locale).common.backToList).click();
    // The navigator keeps the earlier list, hidden, under the new one.
    await expect(page.getByTestId("places-list")).toHaveCount(2);
    await expect(page.getByTestId("places-list").last()).toBeVisible();

    const boats = widgetCopy("transport", locale);
    await open(page, "transport", locale);
    await expect(
      page.getByRole("heading", { level: 2, name: boats.schedules.heading }),
    ).toBeVisible();
    await picture(page, info, "04-boats");
    const host = page.getByTestId("transport-host");
    // The island's own boats open first.
    await expect(host.getByRole("tab", { selected: true }).first()).toHaveText(
      /Synthetic Cotijuba pier/,
    );
    await expect(host.getByTestId("today")).toBeVisible();
    await host.getByRole("tab", { name: boats.detail.heading }).click();
    await expect(host.getByRole("heading", { level: 3 })).toHaveCount(7);
    await picture(page, info, "05-boat-week");
    await backToPlaces(page, locale);

    const tides = widgetCopy("tides", locale);
    await open(page, "tides", locale);
    await expect(page.getByTestId("tide-bar").first()).toBeVisible();
    for (const word of [tides.high, tides.low]) {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText(/Synthetic tide provider/)).toBeVisible();
    await picture(page, info, "06-tides");
    await backToPlaces(page, locale);

    const services = widgetCopy("local-services", locale);
    await open(page, "local-services", locale);
    const directory = page.getByTestId("local-services-directory");
    await expect(directory).toBeVisible();
    // A call button only where a phone is published, with consent.
    await expect(
      directory.getByTestId("local-service-call-condutor-a"),
    ).toHaveText(services.call);
    await expect(
      directory.getByTestId("local-service-condutor-c"),
    ).toContainText(services.noContact);
    await expect(
      directory.getByTestId("local-service-call-condutor-c"),
    ).toHaveCount(0);
    await picture(page, info, "07-moto-taxi");
    await backToPlaces(page, locale);

    expect(errors).toEqual([]);
  });
}

for (const locale of ["en", "pt-BR"] as const) {
  test(`weather in ${locale}: on the home page, on its own page and from the tides`, async ({
    page,
  }, info) => {
    const words = appCopy(locale).weather;
    const credit = words.source.replace(
      "{{source}}",
      "Synthetic weather provider",
    );
    await page.goto(`/${locale}`);
    await expect(page.getByTestId("weather-pill")).toContainText(/^\d+°$/);
    const card = page.getByTestId("weather-card");
    await expect(card).toContainText(credit);
    await picture(page, info, "home-weather");
    await card.getByText(words.see).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/weather$`));
    const own = page.getByTestId("weather");
    await expect(own.getByTestId("weather-tiles")).toBeVisible();
    await expect(
      own.getByRole("heading", { name: words.nextDays }),
    ).toBeVisible();
    await expect(own).toContainText(credit);
    await picture(page, info, "weather");

    await page.goto(`/${locale}/widgets/tides`);
    await expect(page.getByTestId("tide-bar").first()).toBeVisible();
    await page
      .getByRole("link", { name: widgetCopy("tides", locale).weather.link })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/weather$`));
    await expect(page.getByTestId("weather-tiles")).toBeVisible();
  });
}

interface BoatsAnswer {
  data: {
    departures: {
      route_from: string;
      departs_at: string;
      local_time: string;
      day: string;
    }[];
  };
}

for (const [wrong, off] of [
  ["ahead", 3],
  ["behind", -3],
] as const) {
  // SPEC.md 9: a boat still to come never disappears, and one that left never
  // stays, because a phone's clock is wrong.
  test(`home shows the API's next boat on a phone three hours ${wrong}`, async ({
    page,
  }, info) => {
    await page.clock.setSystemTime(Date.now() + off * 3_600_000);
    const answer = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/boats/next"),
    );
    await page.goto("/en");
    const { data } = (await (await answer).json()) as BoatsAnswer;
    // The first boat off the island, or the one after it if it leaves now.
    const [first, second] = data.departures.filter(({ route_from }) =>
      route_from.includes("Cotijuba"),
    );
    if (first === undefined) throw new Error("the seed has no boat to come");
    const left = (Date.parse(first.departs_at) - Date.now()) / 60_000;
    const times = [first, ...(left < 2 && second ? [second] : [])];
    await expect(page.getByTestId("next-boat-time")).toHaveText(
      new RegExp(`^(?:${times.map((boat) => boat.local_time).join("|")})$`),
    );
    if (left >= 2 && first.day === "today") {
      // A minute either way: the page and this test read the clock apart.
      const says = [-1, 0, 1].map((near) => {
        const minutes = Math.floor(left) + near;
        const hours = Math.floor(minutes / 60);
        return hours > 0
          ? `in ${hours} h ${minutes % 60} min`
          : `in ${minutes} min`;
      });
      await expect(page.getByTestId("next-boats")).toContainText(
        new RegExp(says.join("|")),
      );
    }
    await picture(page, info, `home-clock-${wrong}`);
  });
}

test.describe("before a tide table is licensed", () => {
  test.beforeAll(async ({ request }) => {
    expect((await request.post(`${CONTROL}/stop`)).ok()).toBe(true);
    const started = await request.post(`${CONTROL}/start?tides=none`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
  });
  // Later specs get the full seed again.
  test.afterAll(async ({ request }) => {
    expect((await request.post(`${CONTROL}/stop`)).ok()).toBe(true);
    const started = await request.post(`${CONTROL}/start`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
  });

  for (const locale of ["en", "pt-BR"] as const) {
    test(`the tides screen says so in ${locale}, and shows no height`, async ({
      page,
    }, info) => {
      const tides = widgetCopy("tides", locale);
      await page.goto(`/${locale}/places`);
      await open(page, "tides", locale);
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: tides.unavailable.no_series,
        }),
      ).toBeVisible();
      await expect(page.getByText(tides.noFallback)).toBeVisible();
      await expect(page.getByTestId("tide-bar")).toHaveCount(0);
      await expect(page.getByText(/\d\s?m\b/)).toHaveCount(0);
      await picture(page, info, "08-tides-unavailable");
    });
  }
});
