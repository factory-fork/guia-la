// The scheduled weather job (issue #228): one forecast per target, checked,
// retried a bounded number of times and stored through the repository.
import type { RepositoryContext } from "@guia-la/db";

import type { IngestDeps } from "./job";
import type {
  WeatherFailure,
  WeatherPoint,
  WeatherProvider,
} from "./weather-provider";

export interface WeatherTarget {
  destinationSlug: string;
  point: WeatherPoint;
  provider: string;
}

// RED (weather-228): no target and no work until the job is built;
// test/weather-ingest.test.ts is its specification.
export const WEATHER_TARGETS: readonly WeatherTarget[] = [];

export type WeatherOutcome =
  | {
      target: WeatherTarget;
      kind: "stored" | "superseded";
      attempts: number;
      /** When the attempt that succeeded began. */
      fetchedAt: number;
    }
  | {
      target: WeatherTarget;
      kind: "failed";
      attempts: number;
      reason: WeatherFailure;
    }
  | {
      target: WeatherTarget;
      kind: "skipped";
      reason: "unknown_destination" | "unknown_provider";
    }
  | { target: WeatherTarget; kind: "error" };

/** Every target in sequence; one target's failure never stops the next. */
export async function runWeatherIngest(
  ctx: RepositoryContext,
  targets: readonly WeatherTarget[],
  providers: Readonly<Record<string, WeatherProvider>>,
  deps: IngestDeps,
): Promise<WeatherOutcome[]> {
  void [ctx, targets, providers, deps];
  return [];
}
