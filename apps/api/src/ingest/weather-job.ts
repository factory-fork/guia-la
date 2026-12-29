// The scheduled weather job (issue #228): one forecast per target, checked,
// retried a bounded number of times and stored through the repository.
import { InvalidForecastError } from "@guia-la/db";
import type { Repository, RepositoryContext } from "@guia-la/db";

import { PLAN_LIMITS, readPlan } from "../plan";
import { coversPresent } from "../weather";
import {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
  RUN_BUDGET_MS,
} from "./budget";
import { raceDeadline } from "./deadline";
import type { IngestDeps } from "./job";
import type {
  WeatherFailure,
  WeatherPoint,
  WeatherProvider,
  WeatherResult,
} from "./weather-provider";

export interface WeatherTarget {
  destinationSlug: string;
  point: WeatherPoint;
  provider: string;
}

/** One forecast for the whole island, at a fixed point. */
export const WEATHER_TARGETS: readonly WeatherTarget[] = [
  {
    destinationSlug: "cotijuba",
    point: { latitude: -1.26, longitude: -48.56 },
    provider: "open-meteo",
  },
];

type ForecastOutcome =
  | {
      kind: "stored" | "superseded";
      attempts: number;
      /** When the attempt that succeeded began. */
      fetchedAt: number;
    }
  | { kind: "failed"; attempts: number; reason: WeatherFailure };

export type WeatherOutcome =
  | (ForecastOutcome & { target: WeatherTarget })
  | {
      target: WeatherTarget;
      kind: "skipped";
      reason: "unknown_destination" | "unknown_provider";
    }
  | { target: WeatherTarget; kind: "error" };

type Attempt =
  Extract<WeatherResult, { ok: true }> | { ok: false; reason: WeatherFailure };

/** One target's bounded fetch/check/write loop. */
async function ingestForecast(
  repo: Repository,
  zone: string,
  provider: WeatherProvider,
  point: WeatherPoint,
  deps: IngestDeps,
): Promise<ForecastOutcome> {
  const source = provider.source;
  const start = deps.now().getTime();
  // Reported when no attempt could start at all, as in the tide job.
  let reason: WeatherFailure = "provider_error";
  let attempts = 0;
  while (attempts < MAX_ATTEMPTS) {
    // One sample per attempt: its budget, its record and, when it succeeds,
    // the forecast's fetch time all describe the instant it began.
    const attemptAt = deps.now().getTime();
    const budget = RUN_BUDGET_MS - (attemptAt - start);
    if (budget <= 0) break;
    attempts += 1;
    const result = await raceDeadline<Attempt>(
      (signal) => provider.fetchForecast(point, signal),
      (failure) => ({ ok: false, reason: failure }),
      deps,
      Math.min(ATTEMPT_TIMEOUT_MS, budget),
    );
    if (result.ok) {
      // The store checks the forecast, whoever made it. A check here as well
      // would cost CPU time that the free plan counts. A forecast for another
      // time is as useless as a broken one, and must not replace a good one.
      const kind = await repo.weather
        .store({
          source,
          fetchedAt: attemptAt,
          payload: result.payload,
          usable: (payload) =>
            coversPresent(payload, new Date(attemptAt), zone),
        })
        .catch((error: unknown) => {
          if (error instanceof InvalidForecastError) return null;
          throw error;
        });
      if (kind !== null) {
        deps.log?.({
          event: kind === "stored" ? "weather_stored" : "weather_superseded",
          attempt: attempts,
        });
        return { kind, attempts, fetchedAt: attemptAt };
      }
      reason = "invalid_output";
    } else {
      reason = result.reason;
    }
    // D1 is the only lasting record: the launch Worker keeps no logs. Written
    // before sleeping, so a crash keeps the evidence.
    await repo.weather.recordFailure({ source, attemptAt, reason });
    deps.log?.({ event: "weather_failed", reason, attempt: attempts });
    // A wrong answer stays wrong, and a retry within seconds only adds load
    // to a spent limit: the next run is an hour away.
    if (reason === "invalid_output" || reason === "rate_limited") break;
    const backoff = BACKOFF_MS[attempts - 1];
    if (
      backoff === undefined ||
      RUN_BUDGET_MS - (deps.now().getTime() - start) < backoff
    ) {
      break;
    }
    await deps.sleep(backoff);
  }
  return { kind: "failed", attempts, reason };
}

/** Every target in sequence; one target's failure never stops the next. */
export async function runWeatherIngest(
  ctx: RepositoryContext,
  targets: readonly WeatherTarget[],
  providers: Readonly<Record<string, WeatherProvider>>,
  deps: IngestDeps,
): Promise<WeatherOutcome[]> {
  // The tide job's cap holds here too: a target costs no more D1 queries
  // (at most 2 reads and 4 attempts) and no more time than a tide station.
  if (targets.length > PLAN_LIMITS[readPlan(deps.plan)].ingestMaxTargets) {
    throw new RangeError("too many weather targets");
  }
  const out: WeatherOutcome[] = [];
  for (const target of targets) {
    const slug = target.destinationSlug;
    try {
      const destinationId = await ctx.resolveDestination(slug);
      if (destinationId === null) {
        deps.log?.({ event: "unknown_destination", slug });
        out.push({ target, kind: "skipped", reason: "unknown_destination" });
        continue;
      }
      const provider = providers[target.provider];
      if (provider === undefined) {
        deps.log?.({ event: "unknown_provider", provider: target.provider });
        out.push({ target, kind: "skipped", reason: "unknown_provider" });
        continue;
      }
      const repo = ctx.forDestination(destinationId);
      const destination = await repo.destination.get();
      if (destination === null) {
        out.push({ target, kind: "skipped", reason: "unknown_destination" });
        continue;
      }
      const outcome = await ingestForecast(
        repo,
        destination.timeZone,
        provider,
        target.point,
        deps,
      );
      out.push({ ...outcome, target });
    } catch {
      // A D1 error is logged and the next target continues.
      deps.log?.({ event: "weather_error", slug });
      out.push({ target, kind: "error" });
    }
  }
  return out;
}
