// The scheduled entry of the API Worker (07-9, issue #228): which job a cron
// starts, which destinations and stations are ingested, and the timer-backed
// dependencies of a real run. The Cloudflare trigger itself is not configured
// here (the launch's is in tools/launch/worker-config.ts): this file only
// answers a scheduled event.
import type { RepositoryContext } from "@guia-la/db";

import { TIDE_INGEST_CRON, WEATHER_CRON } from "./ingest/cron";
import { FixtureTideProvider } from "./ingest/fixture-provider";
import { runIngest } from "./ingest/job";
import type { IngestDeps, IngestTarget, TargetOutcome } from "./ingest/job";
import { OpenMeteoProvider } from "./ingest/open-meteo";
import type { TideProvider } from "./ingest/provider";
import { WEATHER_TARGETS, runWeatherIngest } from "./ingest/weather-job";
import type { WeatherOutcome } from "./ingest/weather-job";

export { MAX_TARGETS } from "./ingest/job";

/**
 * One synthetic fixture target. It must not run in production as-is: the
 * rows are labeled "fixture" (owner item: replace the provider before any
 * deploy).
 */
export const TIDE_TARGETS: readonly IngestTarget[] = [
  {
    destinationSlug: "cotijuba",
    stationId: "Cotijuba synthetic station",
    provider: "fixture",
  },
];

export interface ScheduledEventLike {
  cron: string;
  scheduledTime: number;
}

export interface ScheduledOptions {
  deps: IngestDeps;
  /** Of the tide job, like `targets`. */
  providers?: Record<string, TideProvider>;
  targets?: readonly IngestTarget[];
}

/**
 * Whether SCHEDULED_JOBS lets the tide job run. Its provider is a fixture, so
 * a launched site sets the var to "weather" to keep made-up tides out even if
 * the tide cron arrives. Only an absent (or empty) var allows the job: a value
 * nobody foresaw refuses it. The weather job needs no permission.
 */
export const tideJobAllowed = (scheduledJobs: unknown): boolean =>
  scheduledJobs === undefined || scheduledJobs === "";

/** The meter's route for a cron: a known expression, never the event's text. */
export const scheduledRoute = (cron: string): string =>
  "SCHEDULED " +
  (cron === TIDE_INGEST_CRON || cron === WEATHER_CRON ? cron : "unknown");

/** Runs the job of a known cron; any other cron does no work. */
export async function handleScheduled(
  event: ScheduledEventLike,
  ctx: RepositoryContext,
  opts: ScheduledOptions,
): Promise<TargetOutcome[] | WeatherOutcome[]> {
  if (event.cron === WEATHER_CRON) {
    // A forecast is about now, so the event's time plays no part.
    return runWeatherIngest(
      ctx,
      WEATHER_TARGETS,
      { "open-meteo": new OpenMeteoProvider() },
      opts.deps,
    );
  }
  if (event.cron !== TIDE_INGEST_CRON) {
    opts.deps.log?.({ event: "unknown_cron", cron: event.cron });
    return [];
  }
  if (!Number.isSafeInteger(event.scheduledTime)) {
    throw new RangeError("invalid scheduledTime");
  }
  // The window is the local day of the EVENT, not of now(): a delayed
  // dispatch or a retry ingests the day it was meant for.
  return runIngest(
    ctx,
    opts.targets ?? TIDE_TARGETS,
    opts.providers ?? { fixture: new FixtureTideProvider() },
    opts.deps,
    new Date(event.scheduledTime),
  );
}

/** setTimeout-backed sleep and per-attempt deadline for a real run. */
export const realTimers: Pick<IngestDeps, "sleep" | "timeout"> = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timeout: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      // A pending deadline must not keep the process (or a test) alive.
      (timer as unknown as { unref?: () => void }).unref?.();
      // The attempt settled: clear the deadline instead of leaving it armed.
      signal.addEventListener("abort", () => clearTimeout(timer), {
        once: true,
      });
    }),
};

/** One JSON object per line, the Worker log format. */
export const jsonLog: NonNullable<IngestDeps["log"]> = (event) => {
  console.log(JSON.stringify(event));
};
