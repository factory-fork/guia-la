// The priced route at its deadline in a real browser with the real worker:
// the browser stays online while the server answers 503 or stalls past the
// worker's timeout. The worker replays the sanitized saved timetable with its
// marker, and the open page asks again by itself and shows the new live price.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { logPageOnFailure } from "./support";

test.afterEach(logPageOnFailure);

const ROUTE_ID = "r-0123456789abcdef";
const ROUTE_FROM = "Synthetic Cotijuba pier";
const ROUTE_TO = "Synthetic Belem terminal";
const ZONE = "America/Belem";
const API = "/v1/destinations/cotijuba";
const ROUTE_PATH = `${API}/boats/routes/${ROUTE_ID}`;
const INITIAL_TTL_MS = 12_000;

type Failure = "503" | "stall";
type Mode = "live" | Failure;

interface RouteAnswerLog {
  url: string;
  status: number;
  saved: string | null;
  hasFares: boolean | null;
  hasFareCentavos: boolean | null;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

function localDate(now: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function weekdayOf(date: string): (typeof WEEKDAYS)[number] {
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
}

function schedule(now: number, fare?: number) {
  const today = localDate(now);
  return {
    schedule_id: "fx-boat-price",
    operator: "Synthetic River Line",
    days: [...WEEKDAYS],
    departures: ["14:00"],
    valid_from: "2020-01-01",
    valid_until: "9999-12-31",
    validity: "current",
    exceptions: [],
    source: "Synthetic River Line timetable",
    source_url: "https://example.org/synthetic-timetable",
    checked_at: new Date(now - 86_400_000).toISOString(),
    license: "CC-BY-4.0",
    ...(fare !== undefined && {
      fares: {
        source: "Synthetic fare table",
        checkedAt: today,
        validUntil: "9999-12-31",
        rates: { weekday: fare },
      },
    }),
  };
}

function routeData(now: number, fare: number) {
  const today = localDate(now);
  return {
    data_available: true as const,
    timezone: ZONE,
    local_date: today,
    route: {
      route_id: ROUTE_ID,
      route_from: ROUTE_FROM,
      route_to: ROUTE_TO,
    },
    schedules: [schedule(now, fare)],
    days: [
      {
        local_date: today,
        weekday: weekdayOf(today),
        day: "today" as const,
        exception: false,
        departures: [
          {
            schedule_id: "fx-boat-price",
            operator: "Synthetic River Line",
            local_time: "14:00",
            departs_at: new Date(now + 3_600_000).toISOString(),
            departed: false,
            fareCentavos: fare,
            fareInfo: {
              source: "Synthetic fare table",
              checkedAt: today,
              validUntil: "9999-12-31",
            },
          },
        ],
      },
    ],
  };
}

function scheduleList(now: number) {
  return {
    data_available: true as const,
    timezone: ZONE,
    local_date: localDate(now),
    routes: [
      {
        route_id: ROUTE_ID,
        route_from: ROUTE_FROM,
        route_to: ROUTE_TO,
        schedules: [schedule(now)],
      },
    ],
  };
}

function envelope(
  data: unknown,
  now: number,
  ttlMs: number | null,
  source = "seed",
) {
  return {
    data,
    meta: {
      destination: source === "build" ? null : "cotijuba",
      locale: "en",
      fallback: false,
      generated_at: new Date(now).toISOString(),
      source,
      valid_until: ttlMs === null ? null : new Date(now + ttlMs).toISOString(),
      cache: source === "build" ? "public-short" : "no-store",
    },
  };
}

function handleApi(
  failure: Failure,
  state: { modes: Mode[] },
  path: string,
  response: import("node:http").ServerResponse,
) {
  const now = Date.now();
  const send = (status: number, body: unknown) => {
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify(body));
  };
  if (path === "/v1/meta/build") {
    send(
      200,
      envelope(
        {
          commit: "synthetic",
          builtAt: new Date(now).toISOString(),
          migrationHash: "synthetic",
        },
        now,
        null,
        "build",
      ),
    );
    return;
  }
  if (path === `${API}/boats/next`) {
    send(
      200,
      envelope(
        {
          data_available: true,
          timezone: ZONE,
          local_date: localDate(now),
          departures: [],
          next_service_date: null,
        },
        now,
        60_000,
      ),
    );
    return;
  }
  if (path === `${API}/boats/schedules`) {
    send(200, envelope(scheduleList(now), now, 60_000));
    return;
  }
  if (path === ROUTE_PATH) {
    const call = state.modes.length + 1;
    if (call === 1) {
      state.modes.push("live");
      send(200, envelope(routeData(now, 11_111), now, INITIAL_TTL_MS));
      return;
    }
    if (call === 2) {
      state.modes.push(failure);
      if (failure === "503") {
        send(503, {
          error: {
            code: "internal_error",
            reason: "synthetic",
            message: "down",
            requestId: "synthetic",
          },
        });
      }
      // A stall leaves the response open past the worker's timeout.
      return;
    }
    state.modes.push("live");
    send(200, envelope(routeData(now, 22_222), now, 60_000));
    return;
  }
  send(404, {
    error: {
      code: "not_found",
      reason: "not_found",
      message: "no route",
      requestId: "synthetic",
    },
  });
}

/** This test's own static export, on a free port. */
async function staticSite() {
  const server = spawn(
    process.execPath,
    [
      join(__dirname, "../../../tools/story-server/story-server.mjs"),
      "--root",
      join(__dirname, "../dist"),
      "--port",
      "0",
      "--not-found-fallback",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const [line] = (await once(server.stdout, "data")) as [Buffer];
  const url = /http:\S+/.exec(line.toString())?.[0];
  if (!url) throw new Error(`the site did not start: ${line.toString()}`);
  return {
    url,
    close: async () => {
      const gone = once(server, "exit");
      server.kill("SIGKILL");
      await gone;
    },
  };
}

/** The export behind a same-origin API whose route answers are controlled. */
async function apiSite(failure: Failure) {
  const statics = await staticSite();
  const upstreamHost = new URL(statics.url).host;
  const state = { modes: [] as Mode[] };
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (path.startsWith("/v1/")) {
      handleApi(failure, state, path, response);
      return;
    }
    const upstream = httpRequest(
      `${statics.url}${request.url ?? "/"}`,
      {
        method: request.method,
        headers: {
          ...request.headers,
          host: upstreamHost,
          connection: "close",
        },
        agent: false,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the API site has no port");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    state,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await statics.close();
    },
  };
}

/** Record every route answer the page receives, and any online event. */
async function watchRouteAnswers(page: Page) {
  await page.addInitScript(() => {
    const scope = window as unknown as {
      __routeAnswers: {
        url: string;
        status: number;
        saved: string | null;
        hasFares: boolean | null;
        hasFareCentavos: boolean | null;
      }[];
      __onlineEvents: number;
    };
    scope.__routeAnswers = [];
    scope.__onlineEvents = 0;
    window.addEventListener("online", () => {
      scope.__onlineEvents += 1;
    });
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await original(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/boats/routes/")) {
        const record: {
          url: string;
          status: number;
          saved: string | null;
          hasFares: boolean | null;
          hasFareCentavos: boolean | null;
        } = {
          url,
          status: response.status,
          saved: response.headers.get("X-Guia-Saved-Route"),
          hasFares: null,
          hasFareCentavos: null,
        };
        scope.__routeAnswers.push(record);
        void response
          .clone()
          .json()
          .then((body: unknown) => {
            const text = JSON.stringify(body);
            record.hasFares = text.includes('"fares"');
            record.hasFareCentavos = text.includes('"fareCentavos"');
          })
          .catch(() => {});
      }
      return response;
    };
  });
}

const answers = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __routeAnswers: RouteAnswerLog[] })
        .__routeAnswers,
  );

async function waitForAnswer(
  page: Page,
  index: number,
  expected: Omit<RouteAnswerLog, "url">,
  timeout = 30_000,
) {
  await expect
    .poll(
      async () => {
        const entry = (await answers(page))[index];
        if (entry === undefined) return null;
        return {
          status: entry.status,
          saved: entry.saved,
          hasFares: entry.hasFares,
          hasFareCentavos: entry.hasFareCentavos,
        };
      },
      { timeout },
    )
    .toEqual(expected);
}

for (const failure of ["503", "stall"] as const) {
  test(`an online ${failure} at expiry replays the saved timetable, then shows the new price without navigation or reconnect`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const site = await apiSite(failure);
    try {
      await watchRouteAnswers(page);
      await page.goto(`${site.url}/en/places`);
      await expect
        .poll(() =>
          page.evaluate(async (wanted) => {
            const hit = await caches.match(wanted);
            return (
              hit !== undefined && navigator.serviceWorker.controller !== null
            );
          }, "/en/places"),
        )
        .toBe(true);

      await page.goto(`${site.url}/en/widgets/transport`);
      const host = page.getByTestId("transport-host");
      await waitForAnswer(
        page,
        0,
        {
          status: 200,
          saved: null,
          hasFares: true,
          hasFareCentavos: true,
        },
        20_000,
      );
      await expect(host).toContainText("14:00");
      await page.getByTestId("tab-fares").click();
      await expect(host).toContainText("111.11");

      let navigations = 0;
      page.on("framenavigated", (frame) => {
        if (frame === page.mainFrame()) navigations += 1;
      });

      await waitForAnswer(
        page,
        1,
        {
          status: 200,
          saved: "1",
          hasFares: false,
          hasFareCentavos: false,
        },
        30_000,
      );
      await expect(page.getByTestId("tab-fares")).toHaveCount(0);
      await expect(host).toContainText("14:00");
      await expect(host).not.toContainText("111.11");

      await waitForAnswer(
        page,
        2,
        {
          status: 200,
          saved: null,
          hasFares: true,
          hasFareCentavos: true,
        },
        45_000,
      );
      await expect(page.getByTestId("tab-fares")).toBeVisible();
      await page.getByTestId("tab-fares").click();
      await expect(host).toContainText("222.22");
      await expect(host).not.toContainText("111.11");
      await expect(host).toContainText("14:00");

      const log = await answers(page);
      expect(log.map((entry) => entry.saved)).toEqual([null, "1", null]);
      expect(log.map((entry) => entry.hasFares)).toEqual([true, false, true]);
      expect(log.map((entry) => entry.hasFareCentavos)).toEqual([
        true,
        false,
        true,
      ]);
      expect(site.state.modes).toEqual(["live", failure, "live"]);
      expect(navigations).toBe(0);
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __onlineEvents: number }).__onlineEvents,
        ),
      ).toBe(0);
      expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    } finally {
      await site.close();
    }
  });
}
