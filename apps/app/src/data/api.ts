import { Platform } from "react-native";

import {
  createClient,
  type ApiClient,
  type ApiResult,
} from "@guia-la/api-client";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  LocalServiceData,
  TideData,
  WeatherData,
} from "@guia-la/contracts";

import { apiBaseUrlFor, getAppConfig } from "@/config/runtime";

/**
 * The API of this build (spec mvp-cotijuba 3, 4): widget hosts read through
 * @guia-la/api-client here, and only here, for the destination the build
 * serves. A build may have no API at all: APP_API_URL is unset on native.
 */

/**
 * The platform the address rule expects. react-native-web reports "ssr"
 * wherever it finds no window, and a static export is one such place: that
 * is still the web build, so it gets the same API as the page it becomes
 * (spec mvp-cotijuba 3, 6). Native never reports "ssr".
 */
function platform(): string {
  const os: string = Platform.OS;
  return os === "ssr" ? "web" : os;
}

/**
 * The API client of this build, or null when the build has no API address
 * (spec mvp-cotijuba 3).
 */
export function getApiClient(): ApiClient | null {
  const baseUrl = apiBaseUrlFor(getAppConfig().apiUrl, platform());
  return baseUrl === null ? null : createClient({ baseUrl });
}

/** Can this build read the API? A host hands useApiRead a reader, or null. */
export function hasApi(): boolean {
  return getApiClient() !== null;
}

/** The client of this build. A reader called in a build without one rejects. */
function requireClient(): ApiClient {
  const client = getApiClient();
  if (client === null) {
    throw new Error("this build has no API address (APP_API_URL is unset)");
  }
  return client;
}

/**
 * The data of a successful answer. A failed ApiResult rejects with a
 * developer-English message for the logs; a screen shows a catalog string
 * (D-14), never this text.
 */
function dataOf<T>(result: ApiResult<T>): T {
  return answered(result).data;
}

function answered<T>(result: ApiResult<T>) {
  if (result.ok) return result;
  const { code, message, requestId } = result.error;
  throw new Error(
    `API ${result.status} ${code}: ${message} (request ${requestId})`,
  );
}

/** A client that neither reads nor fills the browser's saved answers. */
function requireFreshClient(): ApiClient {
  const baseUrl = apiBaseUrlFor(getAppConfig().apiUrl, platform());
  if (baseUrl === null) {
    throw new Error("this build has no API address (APP_API_URL is unset)");
  }
  return createClient({
    baseUrl,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  });
}

/**
 * The API's own time, in milliseconds. Every answer says when it was made;
 * this one is asked for fresh, past the browser's saved answers, and the
 * offline worker never keeps it.
 */
export async function readServerTime(): Promise<number> {
  const result = await requireFreshClient().getMetaBuild();
  return Date.parse(answered(result).meta.generated_at);
}

/**
 * GET /boats/next, asked with provenance so each departure names its source
 * and checked date. The API answers the default shape or the provenance
 * shape, which is why both are returned.
 */
export async function readNextBoats(
  /** How many, from 1 to 20; the API's own number when left out. */
  limit?: number,
): Promise<BoatData | BoatProvenanceData> {
  const client = requireClient();
  const result = await client.getNextBoats(
    { slug: getAppConfig().destinationId },
    {
      provenance: "1",
      ...(limit !== undefined && { limit: String(limit) }),
    },
  );
  return dataOf(result);
}

/** GET /boats/schedules: every route with its current and upcoming timetables. */
export async function readBoatSchedules(): Promise<BoatScheduleListData> {
  const client = requireClient();
  const result = await client.listBoatSchedules({
    slug: getAppConfig().destinationId,
  });
  return dataOf(result);
}

/** GET /boats/routes/:routeId: one route, its timetables and its week. */
export async function readBoatRoute(routeId: string): Promise<BoatRouteData> {
  const client = requireClient();
  const result = await client.getBoatRoute({
    slug: getAppConfig().destinationId,
    routeId,
  });
  return dataOf(result);
}

/**
 * GET /tides, as the whole result and not the unwrapped data (spec
 * mvp-cotijuba 7). The tide screen reads the envelope: meta.valid_until ends
 * the answer's validity, and an answer that is not ok is what makes the
 * screen show its own error and retry. So nothing is cut down or rejected
 * here; only a build with no API rejects.
 */
export async function readTides(): Promise<ApiResult<TideData>> {
  const client = requireClient();
  return client.getTides({ slug: getAppConfig().destinationId });
}

/**
 * GET /weather, as the whole result like the tides: the envelope says when
 * the answer was made, which stands in for the server's time while that is
 * unknown. Asked for fresh: a phone without a connection must not get a
 * forecast out of the browser's cache.
 */
export async function readWeather(): Promise<ApiResult<WeatherData>> {
  const client = requireFreshClient();
  return client.getWeather({ slug: getAppConfig().destinationId });
}

/**
 * GET /services: the destination's published local services, asked for in
 * the route's locale, in one page of at most 100.
 */
export async function listLocalServices(
  locale: string,
): Promise<LocalServiceData[]> {
  const client = requireClient();
  const result = await client.listLocalServices(
    { slug: getAppConfig().destinationId },
    { locale, limit: "100" },
  );
  return dataOf(result);
}
