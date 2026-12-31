// GET /v1/destinations/:slug/weather (issue #228). The stored forecast answers
// only while it is at most 3 hours old by the server's clock; any other answer
// says why and carries no number. The forecasts here come from
// weather.test-helper.ts: 7 days from local midnight of 6 Dec, the n-th day
// (from 0) with a low of 20 + n and a high of 30 + n. Belem is UTC-3.
import {
  weatherParamsSchema,
  weatherQuerySchema,
  weatherResponseSchema,
} from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXED_NOW, world } from "./seed.test-helper";
import { HOUR_MS, forecast, local } from "./weather.test-helper";
import type { Hour } from "./weather.test-helper";

type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/weather";
const LIMIT = 3 * HOUR_MS;
const FETCHED = local("2026-12-06T09:17");
const after = (at: Date, ms: number) => new Date(at.getTime() + ms);
const maxAge = (res: Response) =>
  Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);

interface Stored {
  source?: string;
  fetchedAt?: Date | null;
  payload?: unknown;
  /** The latest attempt; the fetch itself unless a later one is given. */
  lastAttemptAt?: Date;
  status?: "ok" | "failed";
}

/** A world whose only forecast is `stored`, in Cotijuba (null: none at all). */
async function custom(
  stored: Stored | null,
  now: Date | (() => Date),
  onWeatherRead?: () => void,
) {
  const w = await world({
    now: typeof now === "function" ? now : () => now,
    weather: false,
    onWeatherRead,
  });
  if (stored !== null) {
    const fetchedAt =
      stored.fetchedAt === undefined ? FETCHED : stored.fetchedAt;
    const status = stored.status ?? "ok";
    await seedRows(w.stand, w.a, "weatherForecasts", [
      {
        source: stored.source ?? "open-meteo",
        fetchedAt,
        payload:
          fetchedAt === null
            ? null
            : (stored.payload ?? forecast("2026-12-06")),
        lastAttemptAt: stored.lastAttemptAt ?? fetchedAt ?? FETCHED,
        status,
        failureReason: status === "failed" ? "SECRET provider text" : null,
      },
    ]);
    w.stand.resetInvocation();
  }
  const res = await w.get(BASE);
  const body = (await res.json()) as Body;
  // Available or not, the state of the forecast is an answer, not an error.
  expect(res.status, JSON.stringify(body)).toBe(200);
  return { res, body, w };
}

/** Cotijuba's answer when each hour is changed by `edit`, at 09:20. */
const edited = async (edit: (wall: string) => Partial<Hour>) =>
  (
    await custom(
      { payload: forecast("2026-12-06", edit) },
      local("2026-12-06T09:20"),
    )
  ).body;

/** Whether any value in the tree is a number. */
const hasNumber = (value: unknown): boolean =>
  typeof value === "number" ||
  (typeof value === "object" &&
    value !== null &&
    Object.values(value).some(hasNumber));

/** An unavailable answer: exactly its five keys, no number, briefly cached. */
function expectUnavailable(
  { res, body }: { res: Response; body: Body },
  expected: { reason: string; local_date: string; last_good: Date | null },
) {
  expect(body.data).toEqual({
    data_available: false,
    reason: expected.reason,
    timezone: "America/Belem",
    local_date: expected.local_date,
    last_good_fetch_at: expected.last_good?.toISOString() ?? null,
  });
  expect(hasNumber(body.data)).toBe(false);
  expect(JSON.stringify(body)).not.toContain("SECRET");
  expect(weatherResponseSchema.safeParse(body).success).toBe(true);
  expect(maxAge(res)).toBeLessThanOrEqual(15);
}

afterEach(() => vi.restoreAllMocks());

describe("weather: available", () => {
  it("serves the raw numbers with their source, and the contract", async () => {
    const { body } = await custom({}, local("2026-12-06T09:20"));
    expect(weatherResponseSchema.safeParse(body).success).toBe(true);
    const { hours, days, ...rest } = body.data;
    expect(rest).toEqual({
      data_available: true,
      timezone: "America/Belem",
      local_date: "2026-12-06",
      source: {
        name: "Open-Meteo",
        url: "https://open-meteo.com/",
        license: "CC BY 4.0",
        license_url: "https://creativecommons.org/licenses/by/4.0/",
      },
      fetched_at: "2026-12-06T12:17:00.000Z",
      expires_at: "2026-12-06T15:17:00.000Z",
    });
    // Not rounded: the pages do that.
    expect(hours[0]).toEqual({
      at: "2026-12-06T12:00:00.000Z",
      local_time: "09:00",
      temp_c: 26.4,
      feels_c: 29.7,
      humidity: 81,
      wind_kmh: 12.6,
      wind_deg: 95,
      code: 2,
      rain_chance: 10,
      uv: 3.35,
      is_day: true,
    });
    expect(days[0]).toEqual({
      date: "2026-12-06",
      high_c: 30,
      low_c: 20,
      rain_chance: 10,
      code: 2,
      sunrise: "2026-12-06T09:08:00.000Z",
      sunset: "2026-12-06T21:20:00.000Z",
    });
    expect(body.meta).toMatchObject({
      destination: "cotijuba",
      cache: "public-short",
      generated_at: "2026-12-06T12:20:00.000Z",
    });
  });

  it("lists the current hour and the next 24, in order, day and night", async () => {
    const { body } = await custom({}, local("2026-12-06T09:59"));
    const { hours } = body.data;
    expect(hours).toHaveLength(25);
    expect(hours.map((h: Body) => Date.parse(h.at))).toEqual(
      Array.from(
        { length: 25 },
        (_, i) => local("2026-12-06T09:00").getTime() + i * HOUR_MS,
      ),
    );
    expect(hours.at(-1).local_time).toBe("09:00");
    const isDay = Object.fromEntries(
      hours.slice(0, 24).map((h: Body) => [h.local_time, h.is_day]),
    );
    expect(isDay).toMatchObject({
      "12:00": true,
      "17:00": true,
      "20:00": false,
      "03:00": false,
      "08:00": true,
    });
  });

  it("lists today and the next 5 days", async () => {
    const { body } = await custom({}, local("2026-12-06T09:20"));
    expect(
      body.data.days.map((d: Body) => [d.date, d.high_c, d.low_c]),
    ).toEqual([
      ["2026-12-06", 30, 20],
      ["2026-12-07", 31, 21],
      ["2026-12-08", 32, 22],
      ["2026-12-09", 33, 23],
      ["2026-12-10", 34, 24],
      ["2026-12-11", 35, 25],
    ]);
  });

  it("leaves out a day whose hours are incomplete", async () => {
    const payload = forecast("2026-12-06");
    // Today lost its first hours; nothing may stand in for its high and low.
    payload.hours = payload.hours.slice(5);
    const { body } = await custom({ payload }, local("2026-12-06T09:20"));
    expect(body.data.days.map((d: Body) => d.date)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(body.data.hours).toHaveLength(25);
  });

  it("counts hours already gone, and the night, in a day's high, low and rain", async () => {
    const body = await edited((wall) =>
      wall === "2026-12-06T02:00"
        ? { temp_c: 38.25, rain_chance: 35 }
        : wall === "2026-12-06T23:00"
          ? { temp_c: 15.75 }
          : {},
    );
    expect(body.data.days[0]).toMatchObject({
      high_c: 38.25,
      low_c: 15.75,
      rain_chance: 35,
    });
  });
});

describe("weather: the day's code", () => {
  const codeOf = (body: Body) => body.data.days[0].code;

  it.each([61, 80, 95])(
    "is rain code %d once one hour has a chance of 50",
    async (code) => {
      const body = await edited((wall) =>
        wall === "2026-12-06T15:00" ? { code, rain_chance: 50 } : {},
      );
      expect(codeOf(body)).toBe(code);
    },
  );

  it("is no rain code at 49%, even when most of the day has one", async () => {
    // 08:00 to 16:00 is rain at 49%; the rest of the day is code 2.
    const body = await edited((wall) =>
      wall >= "2026-12-06T08:00" && wall <= "2026-12-06T16:00"
        ? { code: 61, rain_chance: 49 }
        : {},
    );
    expect(body.data.days[0]).toMatchObject({ code: 2, rain_chance: 49 });
  });

  it("needs the chance and the rain code in the same hour", async () => {
    const body = await edited((wall) =>
      wall === "2026-12-06T13:00"
        ? { rain_chance: 90 }
        : wall === "2026-12-06T14:00"
          ? { code: 61, rain_chance: 20 }
          : {},
    );
    expect(body.data.days[0]).toMatchObject({ code: 2, rain_chance: 90 });
  });

  it("is otherwise the most frequent code by daylight, not at night", async () => {
    // Code 3 fills 13 hours of the night, code 1 nine hours of daylight.
    const body = await edited((wall) => {
      const clock = Number(wall.slice(11, 13));
      if (clock < 6 || clock >= 19) return { code: 3 };
      return clock >= 8 && clock <= 16 ? { code: 1 } : {};
    });
    expect(codeOf(body)).toBe(1);
  });
});

describe("weather: the 3-hour limit", () => {
  it("answers at exactly 3 hours", async () => {
    const { res, body } = await custom({}, after(FETCHED, LIMIT));
    expect(res.status).toBe(200);
    expect(body.data.data_available).toBe(true);
    expect(body.data.expires_at).toBe("2026-12-06T15:17:00.000Z");
    expect(body.data.hours[0].local_time).toBe("12:00");
    expect(body.meta.valid_until).toBe("2026-12-06T15:17:00.000Z");
    // Nothing is left of it, so nothing may keep it.
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("is stale 1 ms later, with no number", async () => {
    expectUnavailable(await custom({}, after(FETCHED, LIMIT + 1)), {
      reason: "stale",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });

  it("a failed attempt does not hide a 1-hour-old forecast", async () => {
    const now = after(FETCHED, HOUR_MS);
    const { body } = await custom(
      { status: "failed", lastAttemptAt: now },
      now,
    );
    expect(body.data.data_available).toBe(true);
    expect(body.data.fetched_at).toBe(FETCHED.toISOString());
    expect(body.data.hours[0].temp_c).toBe(26.4);
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });

  it("a failed attempt keeps it until exactly 3 hours, then says provider_failed", async () => {
    const stored: Stored = {
      status: "failed",
      lastAttemptAt: after(FETCHED, 2 * HOUR_MS),
    };
    const last = await custom(stored, after(FETCHED, LIMIT));
    expect(last.body.data.data_available).toBe(true);
    expectUnavailable(await custom(stored, after(FETCHED, LIMIT + 1)), {
      reason: "provider_failed",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });
});

describe("weather: honest unavailable states", () => {
  const now = local("2026-12-06T09:20");

  it("no attempt yet is no_forecast", async () => {
    const answer = await custom(null, now);
    expectUnavailable(answer, {
      reason: "no_forecast",
      local_date: "2026-12-06",
      last_good: null,
    });
    expect(answer.res.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("only failed attempts is provider_failed, with no last good fetch", async () => {
    expectUnavailable(
      await custom({ fetchedAt: null, status: "failed" }, now),
      {
        reason: "provider_failed",
        local_date: "2026-12-06",
        last_good: null,
      },
    );
  });

  it("a fetch time in the future is invalid, by 1 ms", async () => {
    const early = await custom({}, after(FETCHED, -1));
    expect(early.body.data).toMatchObject({
      data_available: false,
      reason: "invalid",
    });
    expect(hasNumber(early.body.data)).toBe(false);
    expect(early.body.data).not.toHaveProperty("hours");
    const onTime = await custom({}, FETCHED);
    expect(onTime.body.data.data_available).toBe(true);
  });

  it("a malformed stored forecast is invalid, and logged", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const payload = forecast("2026-12-06", (wall) =>
      // Kelvin: refused by the stored shape.
      wall === "2026-12-06T09:00" ? { temp_c: 304.5 } : {},
    );
    expectUnavailable(await custom({ payload }, now), {
      reason: "invalid",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
    expect(err).toHaveBeenCalledWith(
      "response row dropped",
      expect.objectContaining({ category: "contract_violation" }),
    );
  });

  it("a source nobody can credit is invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expectUnavailable(await custom({ source: "nobody-knows" }, now), {
      reason: "invalid",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });

  it("a fresh forecast without the current hour is invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expectUnavailable(await custom({ payload: forecast("2026-12-07") }, now), {
      reason: "invalid",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });
});

describe("weather: Belem midnight", () => {
  // Fetched at 22:17, when the UTC date is already 7 Dec.
  const stored: Stored = { fetchedAt: local("2026-12-06T22:17") };

  it("23:59 belongs to the old day", async () => {
    const { res, body } = await custom(stored, local("2026-12-06T23:59:59"));
    expect(body.data.local_date).toBe("2026-12-06");
    expect(body.data.hours[0]).toMatchObject({
      at: "2026-12-07T02:00:00.000Z",
      local_time: "23:00",
    });
    expect(body.data.days[0]).toMatchObject({
      date: "2026-12-06",
      high_c: 30,
      low_c: 20,
    });
    expect(body.meta.valid_until).toBe("2026-12-07T03:00:00.000Z");
    expect(maxAge(res)).toBe(1);
  });

  it("00:00 belongs to the new day, and the short last day is left out", async () => {
    const { body } = await custom(stored, local("2026-12-07T00:00"));
    expect(body.data.local_date).toBe("2026-12-07");
    expect(body.data.hours[0]).toMatchObject({
      at: "2026-12-07T03:00:00.000Z",
      local_time: "00:00",
    });
    expect(
      body.data.days.map((d: Body) => [d.date, d.high_c, d.low_c]),
    ).toEqual([
      ["2026-12-07", 31, 21],
      ["2026-12-08", 32, 22],
      ["2026-12-09", 33, 23],
      ["2026-12-10", 34, 24],
      ["2026-12-11", 35, 25],
    ]);
  });

  it("an unavailable answer changes its date with the day, and is not kept past it", async () => {
    const before = await custom(null, local("2026-12-06T23:59:55"));
    expect(before.body.data.local_date).toBe("2026-12-06");
    expect(maxAge(before.res)).toBe(5);
    const next = await custom(null, local("2026-12-07T00:00"));
    expect(next.body.data.local_date).toBe("2026-12-07");
  });
});

describe("weather: how long an answer holds", () => {
  it("until the next full hour, when the forecast lasts longer", async () => {
    const { res, body } = await custom({}, local("2026-12-06T10:20"));
    expect(body.meta.valid_until).toBe("2026-12-06T14:00:00.000Z");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const late = await custom({}, local("2026-12-06T10:59:30"));
    expect(maxAge(late.res)).toBe(30);
  });

  it("until the forecast expires, when that comes first", async () => {
    const { res, body } = await custom({}, local("2026-12-06T12:16:40"));
    expect(body.meta.valid_until).toBe("2026-12-06T15:17:00.000Z");
    expect(maxAge(res)).toBe(20);
  });

  it("a forecast that expires during the read is not served", async () => {
    let now = after(FETCHED, LIMIT);
    const answer = await custom(
      {},
      () => now,
      () => {
        now = after(FETCHED, LIMIT + 1);
      },
    );
    expectUnavailable(answer, {
      reason: "stale",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });

  it("a forecast that expires while the answer is built is not served", async () => {
    // The clock reads the last good instant twice, then a second later.
    let calls = 0;
    const answer = await custom({}, () =>
      after(FETCHED, calls++ < 2 ? LIMIT : LIMIT + 1000),
    );
    expectUnavailable(answer, {
      reason: "stale",
      local_date: "2026-12-06",
      last_good: FETCHED,
    });
  });

  it("midnight during the read moves the date, the hours and the high and low", async () => {
    let now = local("2026-12-06T23:59:59");
    const { body } = await custom(
      { fetchedAt: local("2026-12-06T22:17") },
      () => now,
      () => {
        now = local("2026-12-07T00:00:01");
      },
    );
    expect(body.data.local_date).toBe("2026-12-07");
    expect(body.data.hours[0].local_time).toBe("00:00");
    expect(body.data.days[0]).toMatchObject({
      date: "2026-12-07",
      high_c: 31,
      low_c: 21,
    });
  });
});

describe("weather: request shape and isolation", () => {
  it("refuses every query key", async () => {
    const w = await world();
    for (const q of ["?day=2026-12-06", "?at=1", "?locale=en", "?x="]) {
      const res = await w.get(BASE + q);
      expect(res.status, q).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("an unknown slug is a 404 beside a known one's 200", async () => {
    const w = await world();
    expect((await w.get(BASE)).status).toBe(200);
    const res = await w.get("/v1/destinations/nowhere/weather");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("another destination's forecast never answers for one without", async () => {
    // Only Cotijuba has a forecast; Serra's answer shows no trace of it.
    const { w, body } = await custom({}, after(FETCHED, HOUR_MS));
    expect(body.data.data_available).toBe(true);
    const res = await w.get("/v1/destinations/serra/weather");
    expect(res.status).toBe(200);
    expect(((await res.json()) as Body).data).toEqual({
      data_available: false,
      reason: "no_forecast",
      timezone: "America/Sao_Paulo",
      local_date: "2026-12-06",
      last_good_fetch_at: null,
    });
  });

  it("a request with credentials is never given a public cache header", async () => {
    const w = await world();
    const res = await w.get(BASE, { headers: { authorization: "Bearer x" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("weather: the contract", () => {
  it("takes a slug and no query key", () => {
    expect(weatherParamsSchema.safeParse({ slug: "cotijuba" }).success).toBe(
      true,
    );
    expect(weatherParamsSchema.safeParse({ slug: "Not A Slug" }).success).toBe(
      false,
    );
    expect(weatherQuerySchema.safeParse({}).success).toBe(true);
    expect(weatherQuerySchema.safeParse({ day: "x" }).success).toBe(false);
  });

  it("refuses a number, or an unknown reason, in an unavailable answer", async () => {
    const { body } = await custom(null, FIXED_NOW);
    const accepts = (over: object) =>
      weatherResponseSchema.safeParse({
        ...body,
        data: { ...body.data, ...over },
      }).success;
    expect(accepts({})).toBe(true);
    for (const reason of ["no_forecast", "stale", "provider_failed", "invalid"])
      expect(accepts({ reason }), reason).toBe(true);
    expect(accepts({ reason: "SECRET provider text" })).toBe(false);
    expect(accepts({ temp_c: 31 })).toBe(false);
    expect(accepts({ hours: [] })).toBe(false);
  });
});
