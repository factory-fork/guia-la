// The scheduled entry of the API Worker (07-9, issue #228): which job a cron
// starts, which destinations and stations are ingested, and the timer-backed
// dependencies of a real run. The Cloudflare trigger itself is not configured
// here (the launch's is in tools/launch/worker-config.ts): this file only
// answers a scheduled event.
import type { RepositoryContext } from "@guia-la/db";

import {
  TIDE_INGEST_CRON,
  TIDE_JOB,
  WEATHER_CRON,
  WEATHER_JOB,
} from "./ingest/cron";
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
 * Whether SCHEDULED_JOBS lets `cron` start its job. A deployment names the
 * one job it may start (cron.ts): the weather job where the owner has
 * activated its provider, the made-up tide job only on a developer's own
 * machine. Another job's value, a value nobody knows, an empty var or none at
 * all refuses. The Worker entry asks before it builds a repository, so a
 * refused event, such as a weather cron that outlived its activation, touches
 * no database. A cron that starts no job is not refused here: there is no job
 * whose permission could fail, and handleScheduled only logs it.
 */
export const scheduledJobAllowed = (
  cron: string,
  scheduledJobs: unknown,
): boolean =>
  cron === TIDE_INGEST_CRON
    ? scheduledJobs === TIDE_JOB
    : cron === WEATHER_CRON
      ? scheduledJobs === WEATHER_JOB
      : true;

/** The meter's route for a cron: a known expression, never the event's text. */
export const scheduledRoute = (cron: string): string =>
  "SCHEDULED " +
  (cron === TIDE_INGEST_CRON || cron === WEATHER_CRON ? cron : "unknown");

/**
 * Runs the job of a known cron; any other cron does no work. A weather run
 * in which a target ended in an error rejects, after every target had its
 * turn.
 */
export async function handleScheduled(
  event: ScheduledEventLike,
  ctx: RepositoryContext,
  opts: ScheduledOptions,
): Promise<TargetOutcome[] | WeatherOutcome[]> {
  if (event.cron === WEATHER_CRON) {
    // A forecast is about now, so the event's time plays no part.
    const outcomes = await runWeatherIngest(
      ctx,
      WEATHER_TARGETS,
      { [WEATHER_JOB]: new OpenMeteoProvider() },
      opts.deps,
    );
    // A target that ended in an error could not do its work: the database
    // failed, or a failure could not be recorded. The Worker runtime counts
    // only a rejected run as failed, and its trigger events are the one place
    // a failed run shows, because the launch Worker keeps no logs. A provider
    // failure that was recorded, and a forecast set aside because a newer one
    // is stored, are the job doing its work (docs/runbooks/launch.md).
    const errors = outcomes.filter((o) => o.kind === "error").length;
    if (errors > 0) {
      throw new Error(
        `weather run failed: ${errors} of ${outcomes.length} targets ended in error`,
      );
    }
    return outcomes;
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
