// The weather ingest (issue #228, docs/features/weather): what is asked of
// Open-Meteo, how its answer becomes our hours, and what a failure leaves
// behind in D1. The answer is a recorded one; nothing here uses the network.
import { weatherPayloadSchema } from "@guia-la/db";
import type { RepositoryContext, WeatherPayload } from "@guia-la/db";
import { seedDestination } from "@guia-la/db/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
} from "../src/ingest/budget";
import type { IngestDeps } from "../src/ingest/job";
import { MAX_WEATHER_BYTES, OpenMeteoProvider } from "../src/ingest/open-meteo";
import { WEATHER_TARGETS, runWeatherIngest } from "../src/ingest/weather-job";
import type { WeatherTarget } from "../src/ingest/weather-job";
import type { WeatherProvider } from "../src/ingest/weather-provider";
import recorded from "./fixtures/open-meteo-forecast.json" with { type: "json" };
import { testBindings } from "./helpers.test-helper";

const H = 3_600_000;
const T0 = Date.parse("2026-12-28T20:05:00Z");
const POINT = { latitude: -1.26, longitude: -48.56 };
// Spelled out, not read from WEATHER_TARGETS: a wrong constant fails its own
// test and not every other one.
const TARGET: WeatherTarget = {
  destinationSlug: "cotijuba",
  point: POINT,
  provider: "open-meteo",
};
const HOURLY = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "wind_speed_10m",
  "wind_direction_10m",
  "weather_code",
  "precipitation_probability",
  "uv_index",
] as const;
/** The entry of an hour's end describes these, so they are read one later. */
const PRECEDING = [
  "weather_code",
  "precipitation_probability",
  "uv_index",
] as const;
type Variable = (typeof HOURLY)[number];

type Answer = Omit<typeof recorded.answer, "hourly" | "hourly_units"> & {
  hourly_units: Record<string, string>;
  hourly: { time: string[] } & Record<Variable, (number | null)[]>;
};
/** A copy of the recorded answer, changed by `edit`. */
function answerOf(edit: (a: Answer) => void = () => {}): Answer {
  const copy = structuredClone(recorded.answer) as Answer;
  edit(copy);
  return copy;
}
const blank = (a: Answer, names: readonly Variable[], from: number, to = 168) =>
  names.forEach((name) => a.hourly[name].fill(null, from, to));

type Reply = (init?: RequestInit) => Response | Promise<Response>;
/** A stand-in for fetch: replies in order, the last one again and again. */
function scripted(...replies: Reply[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const reply = replies[Math.min(calls.length, replies.length - 1)];
    calls.push({
      url: input instanceof Request ? input.url : String(input),
      init,
    });
    if (reply === undefined) throw new Error("no reply scripted");
    return reply(init);
  };
  return { calls, fetchImpl };
}
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    Response.json(body, { status });
const text =
  (body: string, status = 200): Reply =>
  () =>
    new Response(body, {
      status,
      headers: { "content-type": "application/json" },
    });

/** The payload the adapter makes of an answer; fails the test when refused. */
async function payloadOf(answer: Answer): Promise<WeatherPayload> {
  const { fetchImpl } = scripted(json(answer));
  const result = await new OpenMeteoProvider(fetchImpl).fetchForecast(POINT);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) throw new Error(result.reason);
  return weatherPayloadSchema.parse(result.payload);
}
const hourAt = (payload: WeatherPayload, utc: string) =>
  payload.hours.find((h) => h.at === Date.parse(utc));

describe("the request to Open-Meteo", () => {
  it("asks for one point, 7 days and exactly 10 variables, and nothing else", async () => {
    const { calls, fetchImpl } = scripted(json(answerOf()));
    await new OpenMeteoProvider(fetchImpl).fetchForecast(POINT);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe(
      "https://api.open-meteo.com/v1/forecast",
    );
    const query = Object.fromEntries(url.searchParams);
    const hourly = query.hourly?.split(",") ?? [];
    const daily = query.daily?.split(",") ?? [];
    expect([...hourly].sort()).toEqual([...HOURLY].sort());
    expect([...daily].sort()).toEqual(["sunrise", "sunset"]);
    expect(hourly.length + daily.length).toBe(10);
    // No `current`, no key, no contact address, no second place.
    expect([...url.searchParams.keys()].sort()).toEqual([
      "daily",
      "forecast_days",
      "hourly",
      "latitude",
      "longitude",
      "timezone",
    ]);
    expect(query).toMatchObject({
      latitude: "-1.26",
      longitude: "-48.56",
      timezone: "America/Belem",
      forecast_days: "7",
    });
  });

  it("sends no body and names neither the project nor an address", async () => {
    const { calls, fetchImpl } = scripted(json(answerOf()));
    await new OpenMeteoProvider(fetchImpl).fetchForecast(POINT);
    expect(calls).toHaveLength(1);
    const init = calls[0]!.init;
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.body ?? null).toBeNull();
    const headers = JSON.stringify([...new Headers(init?.headers)]);
    expect(headers).not.toMatch(/@|guia|cotijuba|cookie|forwarded/i);
  });

  it("uses the runtime's fetch by default, without a `this` of its own", async () => {
    // A Worker answers "Illegal invocation" when fetch is called as a method.
    const seen: unknown[] = [];
    vi.stubGlobal("fetch", async function (this: unknown) {
      seen.push(this);
      return Response.json(answerOf());
    });
    try {
      const result = await new OpenMeteoProvider().fetchForecast(POINT);
      expect(result.ok).toBe(true);
      expect(seen).toHaveLength(1);
      expect([undefined, globalThis]).toContain(seen[0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("is made for one fixed point on Cotijuba", () => {
    expect(WEATHER_TARGETS).toEqual([TARGET]);
  });
});

describe("the recorded answer in our hours", () => {
  it("notes where the answer came from, when, and its license", () => {
    expect(recorded.recordedAt).toBe("2026-12-28T20:04:13Z");
    expect(recorded.license).toContain("CC BY 4.0");
  });

  it("gives the hour from 16:00 its own air and wind, and the 17:00 entry's rain, UV and code", async () => {
    const payload = await payloadOf(answerOf());
    // 2026-12-31 in Belem. The 16:00 entry itself says code 55, rain 97 and
    // UV 3.3: those describe 15:00 to 16:00.
    expect(hourAt(payload, "2026-12-31T19:00:00Z")).toMatchObject({
      code: 81,
      rain_chance: 99,
      uv: 2.4,
    });
    expect(hourAt(payload, "2026-12-31T18:00:00Z")).toMatchObject({
      code: 55,
      rain_chance: 97,
      uv: 3.3,
    });
    // 2026-12-28 in Belem, every value.
    expect(hourAt(payload, "2026-12-28T19:00:00Z")).toEqual({
      at: Date.parse("2026-12-28T19:00:00Z"),
      temp_c: 29.1,
      feels_c: 33.4,
      humidity: 82,
      wind_kmh: 19.9,
      wind_deg: 346,
      code: 51,
      rain_chance: 100,
      uv: 1.2,
    });
  });

  // Open-Meteo's docs: "Instant for clouds and fog, preceding hour for
  // precipitation". So clouds at 16:00 are the sky of 16:00, and rain at 17:00
  // is the rain from 16:00 to 17:00.
  it.each([
    ["a sky before a sky keeps its own hour", 0, 3, 0],
    ["fog before a clear sky keeps its own hour", 45, 1, 45],
    ["rain in the next entry fell in this hour", 2, 61, 61],
    ["a storm in the next entry was in this hour", 3, 95, 95],
    ["rain in both entries: the later one is this hour's", 51, 81, 81],
    ["rain that is over gives way to the next sky", 80, 2, 2],
  ])("reads the code of an hour: %s", async (_name, own, next, expected) => {
    const payload = await payloadOf(
      answerOf((a) => {
        a.hourly.weather_code[16] = own;
        a.hourly.weather_code[17] = next;
      }),
    );
    expect(hourAt(payload, "2026-12-28T19:00:00Z")?.code).toBe(expected);
  });

  it("maps every hour but the last, which has no successor", async () => {
    const a = answerOf();
    const payload = await payloadOf(a);
    const v = a.hourly;
    const codeOf = (i: number) => {
      const [own, next] = [v.weather_code[i]!, v.weather_code[i + 1]!];
      return next < 50 && own < 50 ? own : next;
    };
    // Entry 0 is Belem midnight, 03:00 UTC.
    const first = Date.parse("2026-12-28T03:00:00Z");
    expect(payload.hours).toEqual(
      Array.from({ length: 167 }, (_, i) => ({
        at: first + i * H,
        temp_c: v.temperature_2m[i],
        feels_c: v.apparent_temperature[i],
        humidity: v.relative_humidity_2m[i],
        wind_kmh: v.wind_speed_10m[i],
        wind_deg: v.wind_direction_10m[i],
        code: codeOf(i),
        rain_chance: v.precipitation_probability[i + 1],
        uv: v.uv_index[i + 1],
      })),
    );
  });

  it("crosses Belem midnight, and the new year, without losing the shift", async () => {
    const payload = await payloadOf(answerOf());
    // 23:00 on 31 December in Belem is already 2027 in UTC. Its rain comes
    // from the entry of 1 January 00:00; its sky, code 2, is its own.
    expect(hourAt(payload, "2027-01-01T02:00:00Z")).toMatchObject({
      temp_c: 25.8,
      code: 2,
      rain_chance: 8,
    });
    expect(hourAt(payload, "2027-01-01T03:00:00Z")).toMatchObject({
      temp_c: 25.7,
    });
  });

  it("keeps the Belem dates, with sunrise and sunset as UTC instants", async () => {
    const payload = await payloadOf(answerOf());
    expect(payload.days.map((d) => d.date)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(payload.days[0]).toEqual({
      date: "2026-12-28",
      sunrise: Date.parse("2026-12-28T09:09:00Z"),
      sunset: Date.parse("2026-12-28T21:21:00Z"),
    });
  });

  describe("on a host in another zone", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it.each([
      ["Asia/Tokyo", -540],
      ["America/Los_Angeles", 480],
    ])("%s gives the same instants", async (zone, offset) => {
      vi.stubEnv("TZ", zone);
      // The host really is there, or this proves nothing.
      expect(new Date(T0).getTimezoneOffset()).toBe(offset);
      const payload = await payloadOf(answerOf());
      expect(payload.hours[0]?.at).toBe(Date.parse("2026-12-28T03:00:00Z"));
      expect(payload.days[0]?.sunrise).toBe(Date.parse("2026-12-28T09:09:00Z"));
    });
  });
});

describe("empty hours at the end", () => {
  it("cuts the tail where every variable is empty", async () => {
    // Entries 0 to 157 are whole; hour 157 has no successor.
    const payload = await payloadOf(answerOf((a) => blank(a, HOURLY, 158)));
    expect(payload.hours).toHaveLength(157);
    expect(payload.hours.at(-1)?.at).toBe(
      Date.parse("2026-12-28T03:00:00Z") + 156 * H,
    );
  });

  it("cuts to the shortest variable when one ends before the others", async () => {
    const payload = await payloadOf(
      answerOf((a) => blank(a, ["uv_index"], 120)),
    );
    expect(payload.hours).toHaveLength(119);
  });

  it("keeps an hour whose successor lacks only the values it does not need", async () => {
    const payload = await payloadOf(
      answerOf((a) => blank(a, ["temperature_2m"], 167)),
    );
    expect(payload.hours).toHaveLength(167);
  });

  it("accepts 48 good hours", async () => {
    const payload = await payloadOf(answerOf((a) => blank(a, HOURLY, 49)));
    expect(payload.hours).toHaveLength(48);
  });
});

// The job, over the real repository on the stand-in D1.

let ctx: RepositoryContext;
let stand: Awaited<ReturnType<typeof testBindings>>["stand"];
let destination: Awaited<ReturnType<typeof seedDestination>>;

beforeEach(async () => {
  const bindings = await testBindings();
  ctx = bindings.repo;
  stand = bindings.stand;
  destination = await seedDestination(stand, {
    id: "d-a",
    slug: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  stand.resetInvocation();
});

const row = () => ctx.forDestination(destination).weather.get();

const GOOD_AT = T0 - H;
const good: WeatherPayload = {
  hours: [
    {
      at: Date.parse("2026-12-28T19:00:00Z"),
      temp_c: 11,
      feels_c: 12,
      humidity: 13,
      wind_kmh: 14,
      wind_deg: 15,
      code: 1,
      rain_chance: 17,
      uv: 8,
    },
  ],
  days: [
    {
      date: "2026-12-28",
      sunrise: Date.parse("2026-12-28T09:09:00Z"),
      sunset: Date.parse("2026-12-28T21:21:00Z"),
    },
  ],
};
/** The forecast of an earlier run, which a failure has to leave alone. */
async function seedGood(fetchedAt = GOOD_AT) {
  const kind = await ctx
    .forDestination(destination)
    .weather.store({ source: "open-meteo", fetchedAt, payload: good });
  expect(kind).toBe("stored");
  stand.resetInvocation();
}

/** One run of the job at T0 on a clock that only sleeps and timeouts move. */
async function run(
  fetchImpl: typeof fetch,
  over: (advance: (ms: number) => void) => Partial<IngestDeps> = () => ({}),
  targets: readonly WeatherTarget[] = [TARGET],
  providers: Record<string, WeatherProvider> = {
    "open-meteo": new OpenMeteoProvider(fetchImpl),
  },
) {
  let t = T0;
  const advance = (ms: number) => {
    t += ms;
  };
  const sleeps: number[] = [];
  const events: { event: string; [k: string]: unknown }[] = [];
  const outcomes = await runWeatherIngest(ctx, targets, providers, {
    now: () => new Date(t),
    sleep: async (ms) => {
      sleeps.push(ms);
      advance(ms);
    },
    timeout: () => new Promise<void>(() => {}),
    log: (event) => events.push(event),
    ...over(advance),
  });
  return { outcomes, sleeps, events };
}

/** The last good forecast is still there, and the row says why it is old. */
async function expectKept(reason: string, lastAttemptAt: number) {
  expect(await row()).toMatchObject({
    source: "open-meteo",
    fetchedAt: new Date(GOOD_AT),
    payload: good,
    status: "failed",
    failureReason: reason,
    lastAttemptAt: new Date(lastAttemptAt),
  });
}

/** The start of the last attempt when nothing but the backoff takes time. */
const LAST_START = T0 + BACKOFF_MS.reduce((sum, ms) => sum + ms, 0);

describe("runWeatherIngest", () => {
  it("stores the recorded forecast with its source and fetch time", async () => {
    await seedGood();
    const { calls, fetchImpl } = scripted(json(answerOf()));
    const { outcomes } = await run(fetchImpl);
    expect(outcomes).toEqual([
      { target: TARGET, kind: "stored", attempts: 1, fetchedAt: T0 },
    ]);
    expect(calls).toHaveLength(1);
    const stored = await row();
    expect(stored).toMatchObject({
      source: "open-meteo",
      fetchedAt: new Date(T0),
      lastAttemptAt: new Date(T0),
      status: "ok",
      failureReason: null,
    });
    const payload = weatherPayloadSchema.parse(stored?.payload);
    expect(payload.hours).toHaveLength(167);
    expect(hourAt(payload, "2026-12-31T19:00:00Z")?.rain_chance).toBe(99);
  });

  it("dates the forecast from the start of the attempt that succeeded", async () => {
    // The first attempt fails; the second takes 5 s to answer.
    let advance: (ms: number) => void = () => {};
    const { fetchImpl } = scripted(text("busy", 503), () => {
      advance(5_000);
      return Response.json(answerOf());
    });
    const { outcomes } = await run(fetchImpl, (a) => {
      advance = a;
      return {};
    });
    const fetchedAt = T0 + BACKOFF_MS[0];
    expect(outcomes).toEqual([
      { target: TARGET, kind: "stored", attempts: 2, fetchedAt },
    ]);
    expect(await row()).toMatchObject({
      fetchedAt: new Date(fetchedAt),
      status: "ok",
      failureReason: null,
    });
  });

  it("never replaces a newer forecast", async () => {
    await seedGood(T0 + H);
    const { fetchImpl } = scripted(json(answerOf()));
    const { outcomes } = await run(fetchImpl);
    expect(outcomes).toMatchObject([{ kind: "superseded", attempts: 1 }]);
    expect(await row()).toMatchObject({ payload: good });
  });

  it.each<[string, Reply]>([
    ["a 500", text("oops", 500)],
    ["a 503", text("busy", 503)],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
  ])(
    "retries %s after 1, 2 and 4 s, then keeps the last good forecast",
    async (_name, reply) => {
      await seedGood();
      const { calls, fetchImpl } = scripted(reply);
      const { outcomes, sleeps } = await run(fetchImpl);
      expect(outcomes).toEqual([
        {
          target: TARGET,
          kind: "failed",
          attempts: MAX_ATTEMPTS,
          reason: "provider_error",
        },
      ]);
      expect(MAX_ATTEMPTS).toBe(4);
      expect(calls).toHaveLength(4);
      expect(sleeps).toEqual([...BACKOFF_MS]);
      await expectKept("provider_error", LAST_START);
    },
  );

  const hanging: [string, Reply][] = [
    ["no answer", () => new Promise<Response>(() => {})],
    [
      "a body that never ends",
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start: (c) => c.enqueue(new TextEncoder().encode("{")),
          }),
        ),
    ],
  ];
  it.each(hanging)(
    "times out on %s, aborts the request and retries",
    async (_name, reply) => {
      await seedGood();
      const { calls, fetchImpl } = scripted(reply);
      const deadlines: number[] = [];
      const { outcomes, sleeps } = await run(fetchImpl, (advance) => ({
        timeout: async (ms) => {
          deadlines.push(ms);
          // Let the request reach the point where it hangs.
          await new Promise((resolve) => setTimeout(resolve, 5));
          advance(ms);
        },
      }));
      expect(outcomes).toMatchObject([
        { kind: "failed", attempts: 4, reason: "timeout" },
      ]);
      expect(calls).toHaveLength(4);
      expect(calls.map((c) => c.init?.signal?.aborted)).toEqual([
        true,
        true,
        true,
        true,
      ]);
      expect(deadlines).toEqual(Array(4).fill(ATTEMPT_TIMEOUT_MS));
      expect(sleeps).toEqual([...BACKOFF_MS]);
      await expectKept("timeout", LAST_START + 3 * ATTEMPT_TIMEOUT_MS);
    },
  );

  it("starts no attempt once the run's time is spent", async () => {
    await seedGood();
    const { calls, fetchImpl } = scripted(
      () => new Promise<Response>(() => {}),
    );
    const { outcomes } = await run(fetchImpl, (advance) => ({
      timeout: async () => advance(70_000),
    }));
    expect(outcomes).toMatchObject([
      { kind: "failed", attempts: 2, reason: "timeout" },
    ]);
    expect(calls).toHaveLength(2);
  });

  it("ends the run at once on a 429", async () => {
    await seedGood();
    const { calls, fetchImpl } = scripted(
      json({ error: true, reason: "Minutely API request limit exceeded" }, 429),
    );
    const { outcomes, sleeps } = await run(fetchImpl);
    expect(outcomes).toEqual([
      { target: TARGET, kind: "failed", attempts: 1, reason: "rate_limited" },
    ]);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    await expectKept("rate_limited", T0);
  });

  it("ends the run on a 429 that follows a retried failure", async () => {
    await seedGood();
    const { calls, fetchImpl } = scripted(text("busy", 503), text("", 429));
    const { outcomes } = await run(fetchImpl);
    expect(outcomes).toMatchObject([
      { kind: "failed", attempts: 2, reason: "rate_limited" },
    ]);
    expect(calls).toHaveLength(2);
    await expectKept("rate_limited", T0 + BACKOFF_MS[0]);
  });

  const edited = (edit: (a: Answer) => void) => json(answerOf(edit));
  /** The recorded answer as if it were for other days. */
  const daysLater = (days: number) =>
    edited((a) => {
      const move = (text: string) =>
        new Date(Date.parse(text.slice(0, 10)) + days * 24 * H)
          .toISOString()
          .slice(0, 10) + text.slice(10);
      a.hourly.time = a.hourly.time.map(move);
      a.daily.time = a.daily.time.map(move);
      a.daily.sunrise = a.daily.sunrise.map(move);
      a.daily.sunset = a.daily.sunset.map(move);
    });
  const unit = (name: string, value: string): [string, Reply] => [
    `${name} in "${value}"`,
    edited((a) => {
      a.hourly_units[name] = value;
    }),
  ];
  it.each<[string, Reply]>([
    ["broken JSON", text(JSON.stringify(answerOf()).slice(0, 4_000))],
    ["an empty body", text("")],
    ["an HTML page", text("<html>maintenance</html>")],
    ["an error object with status 200", json({ error: true, reason: "x" })],
    [
      "a missing variable",
      edited((a) => {
        delete (a.hourly as Partial<Answer["hourly"]>).uv_index;
      }),
    ],
    unit("temperature_2m", "°F"),
    unit("apparent_temperature", "°F"),
    unit("wind_speed_10m", "m/s"),
    unit("precipitation_probability", "mm"),
    unit("time", "unixtime"),
    [
      "another UTC offset",
      edited((a) => {
        a.utc_offset_seconds = -7200;
      }),
    ],
    [
      "another zone",
      edited((a) => {
        a.timezone = "America/Sao_Paulo";
      }),
    ],
    [
      "a shorter hourly array",
      edited((a) => {
        a.hourly.uv_index.pop();
      }),
    ],
    [
      "a shorter daily array",
      edited((a) => {
        a.daily.sunset.pop();
      }),
    ],
    [
      "text for a number",
      edited((a) => {
        (a.hourly.temperature_2m as unknown[])[16] = "29.1";
      }),
    ],
    [
      "a humidity of 140 %",
      edited((a) => {
        a.hourly.relative_humidity_2m[16] = 140;
      }),
    ],
    ["a hole in the air values", edited((a) => blank(a, HOURLY, 60, 61))],
    ["a hole in the UV alone", edited((a) => blank(a, ["uv_index"], 60, 61))],
    [
      "an hour left out of every array",
      edited((a) => {
        a.hourly.time.splice(60, 1);
        HOURLY.forEach((name) => a.hourly[name].splice(60, 1));
      }),
    ],
    ["only 47 good hours", edited((a) => blank(a, HOURLY, 48))],
    // In the right shape, and useless: the page has no present hour in them,
    // or cannot tell whether that hour is dark.
    ["a forecast that ended before now", daysLater(-7)],
    ["a forecast that starts tomorrow", daysLater(1)],
    [
      "a forecast without today's sun",
      edited((a) => {
        a.daily.time.shift();
        a.daily.sunrise.shift();
        a.daily.sunset.shift();
      }),
    ],
    [
      "47 good hours because the rain chance ends early",
      edited((a) => blank(a, PRECEDING, 48)),
    ],
  ])(
    "refuses %s, without a retry, and keeps the last good forecast",
    async (_name, reply) => {
      await seedGood();
      const { calls, fetchImpl } = scripted(reply);
      const { outcomes, sleeps } = await run(fetchImpl);
      expect(outcomes).toEqual([
        {
          target: TARGET,
          kind: "failed",
          attempts: 1,
          reason: "invalid_output",
        },
      ]);
      expect(calls).toHaveLength(1);
      expect(sleeps).toEqual([]);
      await expectKept("invalid_output", T0);
    },
  );

  it("checks the payload of any provider before it is stored", async () => {
    await seedGood();
    const careless: WeatherProvider = {
      source: "careless",
      fetchForecast: async () => ({
        ok: true,
        payload: { hours: [], days: [] },
      }),
    };
    const { outcomes } = await run(
      fetch,
      undefined,
      [{ ...TARGET, provider: "careless" }],
      { careless },
    );
    expect(outcomes).toMatchObject([
      { kind: "failed", attempts: 1, reason: "invalid_output" },
    ]);
    await expectKept("invalid_output", T0);
  });

  it("reads today's sun by the destination's calendar, not by UTC", async () => {
    // 23:30 on the 28th in Belem is already the 29th in UTC.
    const late = Date.parse("2026-12-29T02:30:00Z");
    const only = (date: string) =>
      edited((a) => {
        const i = a.daily.time.indexOf(date);
        a.daily.time = a.daily.time.slice(i, i + 1);
        a.daily.sunrise = a.daily.sunrise.slice(i, i + 1);
        a.daily.sunset = a.daily.sunset.slice(i, i + 1);
      });
    const at = () => ({ now: () => new Date(late) });
    const tomorrow = await run(scripted(only("2026-12-29")).fetchImpl, at);
    expect(tomorrow.outcomes).toMatchObject([
      { kind: "failed", reason: "invalid_output" },
    ]);
    const today = await run(scripted(only("2026-12-28")).fetchImpl, at);
    expect(today.outcomes).toMatchObject([{ kind: "stored" }]);
  });

  it("refuses an answer that says it is over the size cap", async () => {
    await seedGood();
    const { fetchImpl } = scripted(
      () =>
        new Response(JSON.stringify(answerOf()), {
          headers: { "content-length": String(MAX_WEATHER_BYTES + 1) },
        }),
    );
    const { outcomes } = await run(fetchImpl);
    expect(outcomes).toMatchObject([
      { kind: "failed", attempts: 1, reason: "invalid_output" },
    ]);
  });

  it("stops reading an answer that grows past the size cap", async () => {
    await seedGood();
    // Valid JSON with 40 caps of trailing space and no declared length: only
    // a reader that counts refuses it.
    const chunk = new TextEncoder().encode(" ".repeat(MAX_WEATHER_BYTES / 4));
    let pulls = 0;
    const { fetchImpl } = scripted(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start: (c) =>
              c.enqueue(new TextEncoder().encode(JSON.stringify(answerOf()))),
            pull: (c) => {
              pulls += 1;
              if (pulls > 160) c.close();
              else c.enqueue(chunk);
            },
          }),
        ),
    );
    const { outcomes } = await run(fetchImpl);
    expect(outcomes).toMatchObject([
      { kind: "failed", attempts: 1, reason: "invalid_output" },
    ]);
    expect(pulls).toBeLessThan(10);
    await expectKept("invalid_output", T0);
  });

  it("records a first failure when there is no forecast yet", async () => {
    const { fetchImpl } = scripted(text("", 429));
    await run(fetchImpl);
    expect(await row()).toMatchObject({
      source: "open-meteo",
      fetchedAt: null,
      payload: null,
      status: "failed",
      failureReason: "rate_limited",
    });
  });

  it.each<[string, Reply, string]>([
    [
      "a 429",
      json({ error: true, reason: "provider words" }, 429),
      "rate_limited",
    ],
    ["a 500", text("provider words", 500), "provider_error"],
    [
      "a thrown error",
      () => Promise.reject(new Error("provider words")),
      "provider_error",
    ],
    ["a wrong shape", json({ reason: "provider words" }), "invalid_output"],
  ])(
    "stores and logs a fixed reason for %s, never the provider's words",
    async (_name, reply, reason) => {
      const { fetchImpl } = scripted(reply);
      const { events } = await run(fetchImpl);
      expect((await row())?.failureReason).toBe(reason);
      expect(events.map((e) => e.reason)).toContain(reason);
      const raw = await stand.prepare("SELECT * FROM weather_forecasts").all();
      expect(JSON.stringify([raw.results, events])).not.toContain(
        "provider words",
      );
    },
  );

  it("skips an unknown destination or provider without asking anyone", async () => {
    const { calls, fetchImpl } = scripted(json(answerOf()));
    const nowhere = { ...TARGET, destinationSlug: "nowhere" };
    const nobody = { ...TARGET, provider: "nobody" };
    const { outcomes } = await run(fetchImpl, undefined, [nowhere, nobody]);
    expect(outcomes).toEqual([
      { target: nowhere, kind: "skipped", reason: "unknown_destination" },
      { target: nobody, kind: "skipped", reason: "unknown_provider" },
    ]);
    expect(calls).toHaveLength(0);
  });

  it("goes on with the next target when a write fails", async () => {
    const real = ctx;
    let writes = 0;
    ctx = {
      ...real,
      forDestination: (id) => {
        const repo = real.forDestination(id);
        return {
          ...repo,
          weather: {
            ...repo.weather,
            store: (input) => {
              writes += 1;
              return writes === 1
                ? Promise.reject(new Error("D1 is away"))
                : repo.weather.store(input);
            },
          },
        };
      },
    };
    const { fetchImpl } = scripted(json(answerOf()));
    const { outcomes } = await run(fetchImpl, undefined, [TARGET, TARGET]);
    expect(outcomes.map((o) => o.kind)).toEqual(["error", "stored"]);
  });
});
