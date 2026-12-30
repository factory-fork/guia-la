// The hourly weather cron and the SCHEDULED_JOBS lock at the Worker entry
// (issue #228): which job an event starts, which it can never start, what the
// Worker runtime sees of a weather run, and the route its cost is counted
// under. tools/launch/launch.test.ts proves the same with the settings the
// launch writes.
import { createCostLedger, createRepositoryContext } from "@guia-la/db";
import { seedDestination } from "@guia-la/db/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import worker, { dispatchScheduled } from "../src/index";
import { MAX_ATTEMPTS } from "../src/ingest/budget";
import {
  JOBS_OFF,
  TIDE_INGEST_CRON,
  TIDE_JOB,
  WEATHER_CRON,
  WEATHER_JOB,
} from "../src/ingest/cron";
import recorded from "./fixtures/open-meteo-forecast.json" with { type: "json" };
import { testBindings } from "./helpers.test-helper";

type Stand = Awaited<ReturnType<typeof testBindings>>["stand"];

// A day the made-up tides cover, so a tide job that did run would show.
const scheduledTime = Date.parse("2026-12-31T03:00:00Z");
let stand: Stand;
let destination: Awaited<ReturnType<typeof seedDestination>>;
let logged: string[];
/** How many times a provider was asked. */
let asked: number;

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
  asked = 0;
  vi.stubGlobal("fetch", async () => {
    asked += 1;
    return Response.json(recorded.answer);
  });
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

const run = (cron: string, vars: Record<string, unknown>, db: Stand = stand) =>
  worker.scheduled({ cron, scheduledTime }, { ...vars, DB: db });
const count = async (table: string) =>
  (await stand.prepare(`SELECT * FROM ${table}`).all()).results.length;
const written = async () => ({
  forecasts: await count("weather_forecasts"),
  tides: await count("tide_observations"),
  tideStatus: await count("tide_fetch_status"),
});
const lines = () => logged.map((line) => JSON.parse(line) as unknown);

/**
 * A stand-in for the D1 binding that throws if the entry so much as looks at
 * it, and keeps what it looked for.
 */
function untouchable() {
  const looked: string[] = [];
  const db = new Proxy(
    {},
    {
      get: (_target, key) => {
        looked.push(String(key));
        throw new Error(`the entry looked at the database: ${String(key)}`);
      },
    },
  );
  return { db, looked };
}

/** The stand-in with every statement on `table` failing, as when D1 is away. */
function away(table: RegExp): Stand {
  return new Proxy(stand, {
    get(target, key) {
      if (key === "prepare") {
        return (sql: string) => {
          if (table.test(sql)) throw new Error("D1_ERROR: away for a test");
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("the scheduled jobs of the Worker entry", () => {
  it("the weather cron stores a forecast when SCHEDULED_JOBS names its provider", async () => {
    await run(WEATHER_CRON, { SCHEDULED_JOBS: WEATHER_JOB });
    expect(asked).toBe(1);
    expect(await written()).toEqual({
      forecasts: 1,
      tides: 0,
      tideStatus: 0,
    });
  });

  // A weather cron can outlive its activation: going back to an earlier
  // version keeps the cron, and a version with the weather off names no job.
  // The entry must stop it before anything is asked or written.
  it.each([
    ["absent", {}],
    ["empty", { SCHEDULED_JOBS: "" }],
    [
      '"off", which a launch sets while the weather is off',
      {
        SCHEDULED_JOBS: JOBS_OFF,
      },
    ],
    ['"weather", which an earlier launch set', { SCHEDULED_JOBS: "weather" }],
    ['"tide-fixture", which names the other job', { SCHEDULED_JOBS: TIDE_JOB }],
    ['"Open-Meteo", in another case', { SCHEDULED_JOBS: "Open-Meteo" }],
    ['" open-meteo", with a space', { SCHEDULED_JOBS: " open-meteo" }],
    ["not text", { SCHEDULED_JOBS: 1 }],
  ])(
    "the weather cron is refused while SCHEDULED_JOBS is %s: it logs that, asks no one and never reaches the database",
    async (_, vars) => {
      const { db, looked } = untouchable();
      await expect(
        run(WEATHER_CRON, vars, db as unknown as Stand),
      ).resolves.toEqual([]);
      expect(looked).toEqual([]);
      expect(asked).toBe(0);
      expect(await written()).toEqual({
        forecasts: 0,
        tides: 0,
        tideStatus: 0,
      });
      expect(lines()).toEqual([
        { event: "scheduled_job_refused", cron: WEATHER_CRON },
      ]);
    },
  );

  it("the tide cron runs only when SCHEDULED_JOBS names the tide fixture, the value no launch sets", async () => {
    await run(TIDE_INGEST_CRON, { SCHEDULED_JOBS: TIDE_JOB });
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
      expect(lines()).toEqual([
        { event: "scheduled_job_refused", cron: TIDE_INGEST_CRON },
      ]);
    },
  );

  // Before the weather the var had to be absent or empty for the tide job to
  // run. That let any site without it load made-up tides; now it runs only
  // where its own value is set, which no launch does.
  it.each([
    ["absent", {}],
    ["empty", { SCHEDULED_JOBS: "" }],
    [
      '"open-meteo", which names the other job',
      { SCHEDULED_JOBS: WEATHER_JOB },
    ],
    ['"fixture", the provider\'s own name', { SCHEDULED_JOBS: "fixture" }],
    ['"TIDE-FIXTURE", in another case', { SCHEDULED_JOBS: "TIDE-FIXTURE" }],
  ])(
    "the tide cron is refused while SCHEDULED_JOBS is %s: it logs that, asks no one and never reaches the database",
    async (_, vars) => {
      const { db, looked } = untouchable();
      await expect(
        run(TIDE_INGEST_CRON, vars, db as unknown as Stand),
      ).resolves.toEqual([]);
      expect(looked).toEqual([]);
      expect(await written()).toEqual({
        forecasts: 0,
        tides: 0,
        tideStatus: 0,
      });
      expect(lines()).toEqual([
        { event: "scheduled_job_refused", cron: TIDE_INGEST_CRON },
      ]);
    },
  );
});

describe("what the Worker runtime sees of a weather run", () => {
  const on = { SCHEDULED_JOBS: WEATHER_JOB };
  const forecast = async () =>
    (
      await stand
        .prepare("SELECT status, failure_reason FROM weather_forecasts")
        .all()
    ).results[0];
  /** Runs of the weather cron the isolate's ledger counts for this day. */
  const counted = async () =>
    (
      await createRepositoryContext({ DB: stand })
        .forDestination(destination)
        .cost.read({ from: "2026-12-31", to: "2026-12-31" })
    ).rows
      .filter((row) => row.route === "SCHEDULED " + WEATHER_CRON)
      .reduce((sum, row) => sum + row.requests, 0);

  // A provider that gives no forecast is not the job failing (D-32 (c),
  // docs/runbooks/launch.md): the run ends, the reason is in D1, the next run
  // asks again. Cloudflare counts these runs as successful, and rightly.
  it("resolves when Open-Meteo's 429 is recorded", async () => {
    vi.stubGlobal("fetch", async () => {
      asked += 1;
      return Response.json({ error: true }, { status: 429 });
    });
    await expect(run(WEATHER_CRON, on)).resolves.toMatchObject([
      { kind: "failed", attempts: 1, reason: "rate_limited" },
    ]);
    expect(asked).toBe(1);
    expect(await forecast()).toMatchObject({
      status: "failed",
      failure_reason: "rate_limited",
    });
  });

  it("resolves when every attempt fails and the last one is recorded", async () => {
    vi.stubGlobal("fetch", async () => {
      asked += 1;
      return new Response("busy", { status: 503 });
    });
    let now = scheduledTime;
    // The backoff passes at once on a clock of the test's own: no real
    // seconds, and the same job code as the entry runs.
    await expect(
      dispatchScheduled(
        { cron: WEATHER_CRON, scheduledTime },
        createRepositoryContext({ DB: stand }),
        {
          now: () => new Date(now),
          sleep: async (ms) => {
            now += ms;
          },
        },
      ),
    ).resolves.toMatchObject([
      { kind: "failed", attempts: MAX_ATTEMPTS, reason: "provider_error" },
    ]);
    expect(asked).toBe(MAX_ATTEMPTS);
    expect(await forecast()).toMatchObject({
      status: "failed",
      failure_reason: "provider_error",
    });
  });

  it("resolves when the fetch is not newer than the forecast that is stored", async () => {
    await run(WEATHER_CRON, on);
    // The clock has not moved, so the next event fetches the same instant.
    await expect(run(WEATHER_CRON, on)).resolves.toMatchObject([
      { kind: "superseded" },
    ]);
    expect(await count("weather_forecasts")).toBe(1);
  });

  // A target in error could not do its work, and nothing but the run's status
  // in Cloudflare's trigger events says so: the launch Worker keeps no logs.
  it("rejects when the forecast cannot be stored, and still counts the run", async () => {
    const before = await counted();
    await expect(
      run(WEATHER_CRON, on, away(/weather_forecasts/)),
    ).rejects.toThrow("weather run failed: 1 of 1 targets ended in error");
    expect(asked).toBe(1);
    expect(await written()).toEqual({
      forecasts: 0,
      tides: 0,
      tideStatus: 0,
    });
    expect(await counted()).toBe(before + 1);
  });

  it("rejects when a failure cannot be recorded", async () => {
    vi.stubGlobal("fetch", async () => {
      asked += 1;
      return new Response("busy", { status: 503 });
    });
    await expect(
      run(WEATHER_CRON, on, away(/weather_forecasts/)),
    ).rejects.toThrow("weather run failed: 1 of 1 targets ended in error");
    // The record failed before any backoff: there was nothing to retry.
    expect(asked).toBe(1);
    expect(await written()).toEqual({
      forecasts: 0,
      tides: 0,
      tideStatus: 0,
    });
  });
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
