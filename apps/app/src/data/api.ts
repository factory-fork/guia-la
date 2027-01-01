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
import { API_READ_DEADLINE_MS } from "@/hooks/use-api-read";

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
export function getApiClient(fresh = false): ApiClient | null {
  const baseUrl = apiBaseUrlFor(getAppConfig().apiUrl, platform());
  if (baseUrl === null) return null;
  return createClient({
    baseUrl,
    fetch: fresh
      ? (input, init) => fetch(input, { ...init, cache: "no-store" })
      : undefined,
  });
}

/** Can this build read the API? A host hands useApiRead a reader, or null. */
export function hasApi(): boolean {
  return getApiClient() !== null;
}

/** The client of this build. A reader called in a build without one rejects. */
function requireClient(fresh = false): ApiClient {
  const client = getApiClient(fresh);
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

function answered<T, Extra extends object>(result: ApiResult<T, Extra>) {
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
  const asked = Date.now();
  const began = performance.now();
  const result = await requireFreshClient().getMetaBuild();
  const time = Date.parse(answered(result).meta.generated_at);
  const date = Date.now();
  const steady = performance.now();
  // The screens drop an answer that comes this late, or after a sleep: it says
  // what time it was, not what time it is.
  const late = Math.max(Math.abs(date - asked), steady - began);
  // Every answer is a little old when it arrives, so of two the one that puts
  // the present later is closer: an older answer may come after a newer one.
  if (late < API_READ_DEADLINE_MS && time >= (countedTime() ?? time)) {
    serverTime = { time, date, steady };
  }
  return time;
}

/** The API's time when it was last read, and the phone's two counts then. */
let serverTime: { time: number; date: number; steady: number } | null = null;

/**
 * The present instant by the API's clock, or null while that is unknown. The
 * phone's two counts part when it sleeps or its clock is changed: the API's
 * time is then unknown again, as in hooks/use-server-clock.ts.
 */
export function countedTime(): number | null {
  if (serverTime === null) return null;
  const gone = performance.now() - serverTime.steady;
  const parted = Math.abs(Date.now() - serverTime.date - gone) > 5_000;
  return parted ? null : serverTime.time + gone;
}

/**
 * The release before this one knows no details key and refuses the whole
 * request: 400 bad_request. After `launch:back` an open tab still asks with
 * the key, so it asks once more without it: the boats are still there, only
 * their details are not. No other refusal is asked again.
 */
function refusedDetails(result: ApiResult<unknown>): boolean {
  return (
    !result.ok && result.status === 400 && result.error.code === "bad_request"
  );
}

/**
 * GET /boats/next, asked with provenance so each departure names its source
 * and checked date. The API answers the default shape or the provenance
 * shape, which is why both are returned.
 */
export async function readNextBoats(
  /** How many, from 1 to 20; the API's own number when left out. */
  limit?: number,
): Promise<(BoatData | BoatProvenanceData) & { fareDeadline?: number }> {
  const client = requireClient(true);
  const start = performance.now();
  const params = { slug: getAppConfig().destinationId };
  let result = await client.getNextBoats(params, {
    provenance: "1",
    details: "1",
    ...(limit !== undefined && { limit: String(limit) }),
  });
  if (refusedDetails(result)) {
    result = await client.getNextBoats(params, {
      provenance: "1",
      ...(limit !== undefined && { limit: String(limit) }),
    });
  }
  const { data, meta } = answered(result);
  if (!data.departures.some((d) => d.fareCentavos !== undefined)) return data;
  return timeFares(data, meta, start);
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
export async function readBoatRoute(
  routeId: string,
): Promise<BoatRouteData & { fareDeadline?: number }> {
  const client = requireClient(true);
  const start = performance.now();
  const params = { slug: getAppConfig().destinationId, routeId };
  let result = await client.getBoatRoute(params, { details: "1" });
  if (refusedDetails(result)) {
    result = await client.getBoatRoute(params, {});
  } else if (!result.ok && result.status === 0) {
    // No answer at all. Until the new offline worker takes over, the previous
    // one still holds the route under its address without the key. It has no
    // prices, so it is due at once: the open page soon asks again.
    const { data } = answered(await client.getBoatRoute(params, {}));
    return { ...data, fareDeadline: 0 };
  }
  const { data, meta, saved } = answered(result);
  if (saved) return { ...data, fareDeadline: 0 };
  if (!data.data_available || !data.schedules.some((s) => s.fares)) return data;
  return timeFares(data, meta, start);
}

// Start at request time to include latency. Only the server decides the
// local day and the next departure. A phone only counts elapsed time.
function timeFares<T>(
  data: T,
  meta: { generated_at: string; valid_until: string | null },
  start: number,
) {
  const ttl = meta.valid_until
    ? Date.parse(meta.valid_until) - Date.parse(meta.generated_at)
    : 0;
  const deadline = start + ttl;
  return { ...data, fareDeadline: deadline > performance.now() ? deadline : 0 };
}

/**
 * GET /tides, as the whole result and not the unwrapped data (spec
 * mvp-cotijuba 7). The tide screen reads the envelope: meta.valid_until ends
 * the answer's validity, and an answer that is not ok is what makes the
 * screen show its own error and retry. So nothing is cut down or rejected
 * here; only a build with no API rejects. details=1 opts in to the next day's
 * first tide; without it the answer is the one the previous release parses.
 * An API that refuses the key (an open tab after a rollback) or does not
 * answer at all (the previous offline worker only saved the plain address)
 * is asked once more without it, and that answer is returned whole.
 *
 * On a stalled connection the saved answer opens. The offline worker does that
 * after 4 seconds, but the previous one only for the plain address, so the
 * page looks for itself just before the screen gives up at 5. `saved: false`
 * leaves that out, for a read whose purpose is to save a new answer.
 */
export async function readTides({ saved = true } = {}): Promise<
  ApiResult<TideData>
> {
  const asked = askTides();
  if (!saved) return asked;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SAVED_TIDES_MS);
  });
  try {
    const first = await Promise.race([asked, slow.then(savedTides)]);
    return first ?? (await asked);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * As late as leaves time to read the saved answer before the tide screen's 5
 * seconds: until then the network's own answer still comes first.
 */
const SAVED_TIDES_MS = 4_700;

/**
 * The newest tides in the browser's saved answers that are still valid. Never
 * asks the network. An expired one would replace the screen's "Try again" with
 * an answer that can't be used. The API's time decides that, and the phone's
 * clock only while the API's time is unknown (SPEC.md 9), as on the screen,
 * which still checks the validity itself.
 */
async function savedTides(): Promise<ApiResult<TideData> | null> {
  const baseUrl = apiBaseUrlFor(getAppConfig().apiUrl, platform());
  if (baseUrl === null || typeof caches === "undefined") return null;
  const client = createClient({
    baseUrl,
    fetch: async (url) => {
      const saved = await caches.match(url);
      if (!saved) throw new Error("no saved tides");
      return saved;
    },
  });
  const params = { slug: getAppConfig().destinationId };
  const found = await Promise.all([
    client.getTides(params, { details: "1" }),
    client.getTides(params, {}),
  ]);
  const now = countedTime() ?? Date.now();
  let newest: Extract<ApiResult<TideData>, { ok: true }> | null = null;
  for (const result of found) {
    if (!result.ok) continue;
    const { generated_at, valid_until } = result.meta;
    if (valid_until !== null && Date.parse(valid_until) <= now) continue;
    if (
      newest === null ||
      Date.parse(generated_at) > Date.parse(newest.meta.generated_at)
    ) {
      newest = result;
    }
  }
  return newest;
}

async function askTides(): Promise<ApiResult<TideData>> {
  const client = requireClient();
  const params = { slug: getAppConfig().destinationId };
  let result = await client.getTides(params, { details: "1" });
  if (refusedDetails(result)) {
    result = await client.getTides(params, {});
  } else if (!result.ok && result.status === 0) {
    result = await client.getTides(params, {});
  }
  return result;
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
