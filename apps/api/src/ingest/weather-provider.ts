// The weather provider boundary (issue #228): what the weather job accepts
// from outside. An adapter brings its own URL, checks the provider's raw
// answer and reshapes it; the pages and the job never see that raw answer.

/** The one fixed place a forecast is asked for. Never a visitor's position. */
export interface WeatherPoint {
  latitude: number;
  longitude: number;
}

/**
 * Why a fetch produced no forecast: a fixed code, never the provider's text.
 * `rate_limited` and `invalid_output` end the run; the others are retried.
 */
export type WeatherFailure =
  "provider_error" | "timeout" | "rate_limited" | "invalid_output";

export type WeatherResult =
  /** In the shape of weatherPayloadSchema (@guia-la/db); the store checks it. */
  | { ok: true; payload: unknown }
  // The deadline belongs to the job, so an adapter never reports a timeout.
  | { ok: false; reason: Exclude<WeatherFailure, "timeout"> };

export interface WeatherProvider {
  /** Stored as weather_forecasts.source. */
  readonly source: string;
  fetchForecast(
    point: WeatherPoint,
    /** Aborted when the attempt times out (not when it settles). */
    signal?: AbortSignal,
  ): Promise<WeatherResult>;
}
