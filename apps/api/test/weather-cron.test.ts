// The hourly weather cron and the SCHEDULED_JOBS lock at the Worker entry
// (issue #228): which job an event starts, which it can never start, and the
// route its cost is counted under. tools/launch/launch.test.ts proves the same
// with the settings the launch writes.
import { createCostLedger, createRepositoryContext } from "@guia-la/db";
import { seedDestination } from "@guia-la/db/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import worker, { dispatchScheduled } from "../src/index";
import { TIDE_INGEST_CRON, WEATHER_CRON } from "../src/ingest/cron";
import recorded from "./fixtures/open-meteo-forecast.json" with { type: "json" };
import { testBindings } from "./helpers.test-helper";

type Stand = Awaited<ReturnType<typeof testBindings>>["stand"];

// A day the made-up tides cover, so a tide job that did run would show.
const scheduledTime = Date.parse("2026-12-31T03:00:00Z");
let stand: Stand;
let destination: Awaited<ReturnType<typeof seedDestination>>;
let logged: string[];

beforeEach(async () => {
  // The recorded answer is a forecast for the week that holds this day.
  vi.useFakeTimers({ toFake: ["Date"], now: scheduledTime });
  ({ stand } = await testBindings());
  destination = await seedDestination(stand, {
    id: "d-cot",
    slug: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  stand.resetInvocation();
  vi.stubGlobal("fetch", async () => Response.json(recorded.answer));
  logged = [];
  vi.spyOn(console, "log").mockImplementation((line) => {
    logged.push(String(line));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = (cron: string, vars: Record<string, unknown> = {}) =>
  worker.scheduled({ cron, scheduledTime }, { ...vars, DB: stand });
const count = async (table: string) =>
  (await stand.prepare(`SELECT * FROM ${table}`).all()).results.length;
const written = async () => ({
  forecasts: await count("weather_forecasts"),
  tides: await count("tide_observations"),
  tideStatus: await count("tide_fetch_status"),
});

describe("the scheduled jobs of the Worker entry", () => {
  it.each([
    ["absent", {}],
    ['"weather"', { SCHEDULED_JOBS: "weather" }],
  ])(
    "the weather cron stores a forecast, SCHEDULED_JOBS %s",
    async (_, vars) => {
      await run(WEATHER_CRON, vars);
      expect(await written()).toEqual({
        forecasts: 1,
        tides: 0,
        tideStatus: 0,
      });
    },
  );

  it("the tide cron still runs when SCHEDULED_JOBS is absent", async () => {
    await run(TIDE_INGEST_CRON);
    expect(await written()).toEqual({ forecasts: 0, tides: 1, tideStatus: 1 });
  });

  it.each(["weather", "tides", "WEATHER", "weather,tides", " ", "off"])(
    "SCHEDULED_JOBS %j refuses the tide cron, logs it and writes nothing",
    async (jobs) => {
      await run(TIDE_INGEST_CRON, { SCHEDULED_JOBS: jobs });
      expect(await written()).toEqual({
        forecasts: 0,
        tides: 0,
        tideStatus: 0,
      });
      expect(logged.map((line) => JSON.parse(line) as unknown)).toEqual([
        { event: "scheduled_job_refused", cron: TIDE_INGEST_CRON },
      ]);
    },
  );
});

describe("the cost of a scheduled weather run", () => {
  it("is counted under the weather cron, not the tide cron", async () => {
    // A fresh ledger: the runs of the other tests are not in it.
    const ctx = createRepositoryContext(
      { DB: stand },
      { ledger: createCostLedger() },
    );
    await dispatchScheduled({ cron: WEATHER_CRON, scheduledTime }, ctx);
    const { rows } = await ctx
      .forDestination(destination)
      .cost.read({ from: "2026-12-31", to: "2026-12-31" });
    expect(rows).toMatchObject([
      { route: "SCHEDULED " + WEATHER_CRON, requests: 1 },
    ]);
    expect(rows[0]!.rowsWritten).toBeGreaterThanOrEqual(1);
  });

  it("names the weather cron when the meter fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await dispatchScheduled(
      { cron: WEATHER_CRON, scheduledTime },
      {
        ...createRepositoryContext({ DB: stand }),
        flushMeter: () => {
          throw new Error("injected: meter down");
        },
      },
    );
    expect(error).toHaveBeenCalledWith("cost meter flush failed", {
      category: "cost_meter",
      route: "SCHEDULED " + WEATHER_CRON,
    });
  });
});
