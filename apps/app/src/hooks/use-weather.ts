import type { Weather, WeatherHour } from "@/lib/weather";

export type WeatherState =
  | { status: "loading" }
  | { status: "unavailable"; retry: () => void }
  | {
      status: "ready";
      data: Weather;
      /** The hour that holds `now`. */
      hour: WeatherHour;
      /** The server's time, or the answer's own while that is unknown. */
      now: number;
    };

/**
 * The forecast at the server's present time. The page passes what its own
 * useServerClock says, so that no second clock asks the API. A stub for now.
 */
export const useWeather: (
  clock: Readonly<{ now: number | null; reads: string }>,
) => WeatherState = () => ({ status: "loading" });
