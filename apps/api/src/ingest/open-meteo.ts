// The Open-Meteo adapter behind the WeatherProvider boundary (issue #228).
import type {
  WeatherPoint,
  WeatherProvider,
  WeatherResult,
} from "./weather-provider";

/** The most an answer may weigh; a real one is about 10 kB. */
export const MAX_WEATHER_BYTES = 64 * 1024;

// RED (weather-228): a fail-closed stub. It asks for nothing until the adapter
// is built; test/weather-ingest.test.ts is its specification.
export class OpenMeteoProvider implements WeatherProvider {
  readonly source = "open-meteo";

  constructor(
    // Called as a plain function: a Worker refuses fetch with another `this`.
    private readonly fetchImpl: typeof fetch = (input, init) =>
      fetch(input, init),
  ) {}

  async fetchForecast(
    point: WeatherPoint,
    signal?: AbortSignal,
  ): Promise<WeatherResult> {
    void [this.fetchImpl, point, signal];
    return { ok: false, reason: "provider_error" };
  }
}
