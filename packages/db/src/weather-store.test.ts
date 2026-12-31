// The weather store (issue #228, docs/features/weather): one last good
// forecast per destination in weather_forecasts, the payload shape it takes,
// and the SQL guards that make an older, replayed or failed run harmless.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import * as api from "./index";
import { resolveDestination } from "./destination-id";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { D1Like, Repository } from "./repository";
import { seedDestination, seedRows } from "./test-support";
import { weatherPayloadSchema } from "./validators";
import type { WeatherPayload } from "./validators";

const H = 3_600_000;
/** A whole UTC hour: 15:00, noon in Belém, on 2026-12-06. */
const T0 = Date.UTC(2026, 11, 6, 15);
let d1: ReturnType<typeof createTestD1>;
let repo: Repository;

type Hour = WeatherPayload["hours"][number];
type Day = WeatherPayload["days"][number];
type Store = Parameters<Repository["weather"]["store"]>[0];

/**
 * One forecast hour in our shape. `at` is the UTC epoch-ms instant the hour
 * STARTS at and the entry holds that hour's values: the provider labels the
 * same values with the hour's end, and the adapter shifts them.
 */
const hour = (at: number, over: Partial<Hour> = {}): Hour => ({
  at,
  temp_c: 31.2,
  feels_c: 36.4,
  humidity: 74,
  wind_kmh: 14,
  wind_deg: 90,
  code: 2,
  rain_chance: 10,
  uv: 5.5,
  ...over,
});
/** The n-th day from 2026-12-06. In Belém the sun rises at 05:58 and sets at 18:15. */
const day = (n: number, over: Partial<Day> = {}): Day => ({
  date: `2026-12-${String(6 + n).padStart(2, "0")}`,
  sunrise: Date.UTC(2026, 11, 6 + n, 8, 58),
  sunset: Date.UTC(2026, 11, 6 + n, 21, 15),
  ...over,
});
const payload = (over: Partial<WeatherPayload> = {}): WeatherPayload => ({
  hours: [hour(T0), hour(T0 + H), hour(T0 + 2 * H)],
  days: [day(0), day(1)],
  ...over,
});
const store = (over: Partial<Store> = {}): Store => ({
  source: "prov",
  fetchedAt: T0,
  payload: payload(),
  ...over,
});

/** The good payload with its first hour (or day) changed; loosely typed, so a bad value still type-checks. */
const withHour = (over: Record<string, unknown>) => {
  const [first, ...rest] = payload().hours;
  return { ...payload(), hours: [{ ...first, ...over }, ...rest] };
};
const withDay = (over: Record<string, unknown>) => {
  const [first, ...rest] = payload().days;
  return { ...payload(), days: [{ ...first, ...over }, ...rest] };
};
const without = (row: object, key: string) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => k !== key));

/** The rows as SQLite holds them (JSON still text, instants still numbers): what "unchanged" means below. */
const rawRows = () =>
  d1
    .prepare("SELECT * FROM weather_forecasts ORDER BY destination_id")
    .all<Record<string, unknown>>();
const snapshot = async () => JSON.stringify((await rawRows()).results);

/** A second destination on the same database, with its own repository. */
const other = async () => {
  const b = await seedDestination(d1, {
    id: "d-b",
    slug: "serra",
    name: "Serra",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  return { b, repoB: forDestination(d1, b) };
};
type WeatherSeed = Parameters<typeof seedRows<"weatherForecasts">>[3][number];
/** B's seeded row: a good forecast from another source, so a leak is visible. */
const rowB = (over: Partial<WeatherSeed> = {}): WeatherSeed => ({
  source: "seed-b",
  fetchedAt: new Date(T0),
  payload: payload({ hours: [hour(T0, { temp_c: 1 })] }),
  lastAttemptAt: new Date(T0),
  status: "ok",
  failureReason: null,
  ...over,
});

/**
 * A handle over d1 that records every statement with its bound values. A
 * destination seeded through it gets a handle bound to it.
 */
function recording() {
  const statements: { sql: string; values: unknown[] }[] = [];
  const db: D1Like = {
    prepare: (sql: string) => {
      const stmt = d1.prepare(sql);
      const run = <T>(values: unknown[], call: () => T) => {
        statements.push({ sql, values });
        return call();
      };
      return {
        bind: (...values: unknown[]) => run(values, () => stmt.bind(...values)),
        all: () => run([], () => stmt.all()),
        first: (column?: string) => run([], () => stmt.first(column)),
        raw: (options?: { columnNames?: boolean }) =>
          run([], () => stmt.raw(options)),
        run: () => run([], () => stmt.run()),
      };
    },
    batch: (batched: never[]) => d1.batch(batched),
  };
  return { db, statements };
}

/**
 * The seeded destination's repository over a recording handle. The handle is
 * resolved through that handle too: one minted on d1 is refused there.
 */
const recordingRepo = async () => {
  const { db, statements } = recording();
  const d = await resolveDestination(db, SEED.slug);
  expect(d).not.toBeNull();
  return { statements, r: forDestination(db, d!) };
};

const SEED: Parameters<typeof seedDestination>[1] = {
  id: "d-a",
  slug: "cotijuba",
  name: "Cotijuba",
  defaultLocale: "en",
  locales: ["en"],
  timeZone: "America/Belem",
};

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const d = await seedDestination(d1, SEED);
  repo = forDestination(d1, d);
  d1.resetInvocation();
});

describe("weatherPayloadSchema", () => {
  /**
   * A schema that rejects everything must not pass on the strength of that:
   * the good payload is accepted first, every time.
   */
  function rejects(bad: unknown, why: string) {
    expect(
      weatherPayloadSchema.safeParse(payload()).success,
      "the good payload is accepted",
    ).toBe(true);
    expect(weatherPayloadSchema.safeParse(bad).success, why).toBe(false);
  }

  it("accepts our shape: whole UTC hours with their values, and days with the sun's times", () => {
    const parsed = weatherPayloadSchema.safeParse(payload());
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toEqual(payload());
  });

  it("is exported from the package index, with its type", () => {
    expect(api.weatherPayloadSchema).toBe(weatherPayloadSchema);
    const typed: WeatherPayload = api.weatherPayloadSchema.parse(payload());
    expect(typed).toEqual(payload());
  });

  it("rejects the provider's own answer shape: its columns side by side", () => {
    // What the provider answers; the adapter reshapes it into hours and days.
    rejects(
      {
        hourly: {
          time: ["2026-12-06T15:00"],
          temperature_2m: [31.2],
          apparent_temperature: [36.4],
          relative_humidity_2m: [74],
          wind_speed_10m: [14],
          wind_direction_10m: [90],
          weather_code: [2],
          precipitation_probability: [10],
          uv_index: [5.5],
        },
        daily: {
          time: ["2026-12-06"],
          sunrise: ["2026-12-06T05:58"],
          sunset: ["2026-12-06T18:15"],
        },
      },
      "the provider's hourly and daily blocks",
    );
  });

  it("is strict at every level: an unknown key, a missing key, a null", () => {
    const bad: [string, unknown][] = [
      [
        "an unknown key beside hours and days",
        { ...payload(), timezone: "America/Belem" },
      ],
      ["no hours", { days: payload().days }],
      ["no days", { hours: payload().hours }],
      ["an unknown key in an hour", withHour({ temperature_2m: 31.2 })],
      [
        "an hour without uv",
        { ...payload(), hours: [without(hour(T0), "uv")] },
      ],
      ["a null in an hour", withHour({ temp_c: null })],
      ["a temperature as text", withHour({ temp_c: "31.2" })],
      ["an unknown key in a day", withDay({ temperature_2m_max: 32 })],
      [
        "a day without sunset",
        { ...payload(), days: [without(day(0), "sunset")] },
      ],
      ["null", null],
      ["an array", []],
      ["an empty object", {}],
      ["text", "hours: []"],
    ];
    for (const [why, value] of bad) rejects(value, why);
  });

  it("bounds every number: nothing out of range, NaN or infinite passes", () => {
    const bad: [string, Record<string, unknown>][] = [
      ["temp_c below any weather", { temp_c: -100 }],
      ["temp_c above any weather", { temp_c: 100 }],
      ["feels_c below any weather", { feels_c: -100 }],
      ["feels_c above any weather", { feels_c: 100 }],
      ["humidity below 0", { humidity: -1 }],
      ["humidity above 100", { humidity: 101 }],
      ["wind_kmh below zero", { wind_kmh: -1 }],
      ["wind_kmh beyond any storm", { wind_kmh: 1000 }],
      ["wind_deg below 0", { wind_deg: -1 }],
      ["wind_deg above 360", { wind_deg: 361 }],
      ["code below 0", { code: -1 }],
      ["code above the WMO range", { code: 100 }],
      ["a fractional code", { code: 1.5 }],
      ["code as text", { code: "2" }],
      ["rain_chance below 0", { rain_chance: -1 }],
      ["rain_chance above 100", { rain_chance: 101 }],
      ["uv below 0", { uv: -1 }],
      ["uv beyond any index", { uv: 100 }],
    ];
    for (const field of [
      "temp_c",
      "feels_c",
      "humidity",
      "wind_kmh",
      "wind_deg",
      "code",
      "rain_chance",
      "uv",
    ]) {
      bad.push([field + " NaN", { [field]: Number.NaN }]);
      bad.push([field + " infinite", { [field]: Infinity }]);
    }
    for (const [why, over] of bad) rejects(withHour(over), why);
  });

  it("keeps the ends of the percent and degree ranges: a real answer at the limit is not a bad answer", () => {
    const ends = [
      { humidity: 0 },
      { humidity: 100 },
      { rain_chance: 0 },
      { rain_chance: 100 },
      { wind_deg: 0 },
      { wind_deg: 360 },
    ];
    for (const over of ends) {
      expect(
        weatherPayloadSchema.safeParse(withHour(over)).success,
        JSON.stringify(over),
      ).toBe(true);
    }
  });

  it("accepts weather colder, hotter, windier and sunnier than Cotijuba will see", () => {
    // A bound keeps out garbage (a value in another unit, a sentinel); it must
    // not keep out a real extreme. 0 and 45 °C are far outside the island's
    // weather and far inside any bound that refuses -100 and 100.
    const extremes = [
      { temp_c: 0 },
      { temp_c: 45 },
      { feels_c: 0 },
      { feels_c: 45 },
      { wind_kmh: 0 },
      { wind_kmh: 100 },
      { uv: 0 },
      { uv: 12 },
      { code: 0 },
      { code: 99 },
    ];
    for (const over of extremes) {
      expect(
        weatherPayloadSchema.safeParse(withHour(over)).success,
        JSON.stringify(over),
      ).toBe(true);
    }
  });

  it("requires whole UTC hours, oldest first, each once", () => {
    const hours = (value: unknown) => ({ ...payload(), hours: value });
    const at = (value: unknown) => [{ ...hour(T0), at: value }];
    rejects(hours([hour(T0), hour(T0 + 10 * 60_000)]), "an hour off the hour");
    rejects(hours(at(T0 + 600_000)), "the only hour ten minutes past the hour");
    rejects(
      hours(at("2026-12-06T15:00")),
      "a time string instead of an instant",
    );
    rejects(hours(at(0)), "the epoch");
    rejects(hours(at(-H)), "before the epoch");
    rejects(hours(at(T0 + 1)), "a millisecond off the hour");
    rejects(hours(at(T0 + 0.5)), "a fractional instant");
    rejects(hours(at(Number.NaN)), "NaN");
    rejects(hours(at(Infinity)), "infinite");
    rejects(hours([hour(T0 + H), hour(T0)]), "hours newest first");
    rejects(hours([hour(T0), hour(T0)]), "the same hour twice");
    rejects(
      hours([hour(T0), hour(T0 + H), hour(T0)]),
      "an hour repeated further on",
    );
  });

  it("holds at most 192 hours, and at least one", () => {
    const full = Array.from({ length: 192 }, (_, i) => hour(T0 + i * H));
    expect(
      weatherPayloadSchema.safeParse({ ...payload(), hours: full }).success,
    ).toBe(true);
    rejects(
      { ...payload(), hours: [...full, hour(T0 + 192 * H)] },
      "193 hours",
    );
    rejects(
      { ...payload(), hours: [] },
      "no hour at all: an empty answer must not replace a good forecast",
    );
  });

  it("holds at most 8 days, and at least one", () => {
    const week = Array.from({ length: 8 }, (_, i) => day(i));
    expect(
      weatherPayloadSchema.safeParse({ ...payload(), days: week }).success,
    ).toBe(true);
    rejects({ ...payload(), days: [...week, day(8)] }, "9 days");
    rejects(
      { ...payload(), days: [] },
      "no day at all: the sun and the next days would be gone",
    );
  });

  it("days carry a real calendar date and whole instants for the sun", () => {
    const days = (value: unknown) => ({ ...payload(), days: value });
    for (const date of [
      "2026-12-6",
      "26-12-06",
      "2026-12-06T00:00",
      "2026-13-01",
      "2026-02-30",
      "",
      20261206,
      null,
    ]) {
      rejects(days([{ ...day(0), date }]), "date " + JSON.stringify(date));
    }
    for (const field of ["sunrise", "sunset"]) {
      for (const value of [0, -1, 1.5, "06:08", null, Number.NaN, Infinity]) {
        rejects(
          days([{ ...day(0), [field]: value }]),
          `${field} ${String(value)}`,
        );
      }
    }
    // 05:58 is no whole hour: only the forecast hours sit on the hour.
    expect(weatherPayloadSchema.safeParse(days([day(0)])).success).toBe(true);
  });

  it("requires days oldest first, each once, and each day's sun in order and near its date", () => {
    const days = (value: unknown) => ({ ...payload(), days: value });
    const one = (over: Record<string, unknown>) =>
      days([{ ...day(0), ...over }]);
    rejects(days([day(1), day(0)]), "days newest first");
    rejects(days([day(0), day(0)]), "the same date twice");
    rejects(days([day(0), day(1), day(0)]), "a date repeated further on");
    rejects(
      one({ sunset: Date.UTC(2026, 11, 6, 8, 0) }),
      "sunset before sunrise",
    );
    rejects(
      one({ sunset: Date.UTC(2026, 11, 6, 8, 58) }),
      "sunset at the same instant as sunrise",
    );
    rejects(
      one({
        sunrise: Math.floor(day(0).sunrise / 1000),
        sunset: Math.floor(day(0).sunset / 1000),
      }),
      "sun times in epoch seconds",
    );
    rejects(
      one({
        sunrise: Date.UTC(2026, 11, 6) + 36 * H + 1,
        sunset: Date.UTC(2026, 11, 6) + 36 * H + 2000,
      }),
      "sun times more than 36 h after the date's UTC midnight",
    );
    rejects(
      one({
        sunrise: Date.UTC(2026, 11, 6) - 36 * H - 2000,
        sunset: Date.UTC(2026, 11, 6) - 36 * H - 1000,
      }),
      "sun times more than 36 h before the date's UTC midnight",
    );
    // 36 h on either side of the date's UTC midnight is still near it.
    expect(
      weatherPayloadSchema.safeParse(
        one({
          sunrise: Date.UTC(2026, 11, 6) + 35 * H,
          sunset: Date.UTC(2026, 11, 6) + 36 * H,
        }),
      ).success,
    ).toBe(true);
  });
});

describe("weather.store", () => {
  it("writes the destination's one row: source, fetched_at, payload, and the attempt that fetched it", async () => {
    expect(await repo.weather.store(store())).toBe("stored");
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: new Date(T0),
      payload: payload(),
      lastAttemptAt: new Date(T0),
      status: "ok",
      failureReason: null,
    });
    expect((await rawRows()).results).toHaveLength(1);
  });

  it("get() is null before the first attempt, because the destination has no row", async () => {
    expect((await rawRows()).results).toEqual([]);
    expect(await repo.weather.get()).toBeNull();
  });

  it("the first success after a failure opened the row is stored: no forecast yet is not a newer forecast", async () => {
    // The row exists with fetched_at NULL. A guard that only compares
    // "newer than fetched_at" would refuse every forecast from here on.
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "timeout",
    });
    const next = store({ fetchedAt: T0 + H });
    expect(await repo.weather.store(next)).toBe("stored");
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: new Date(T0 + H),
      payload: next.payload,
      lastAttemptAt: new Date(T0 + H),
      status: "ok",
      failureReason: null,
    });
    expect((await rawRows()).results).toHaveLength(1);
  });

  it("a second store replaces the row: a destination never has two", async () => {
    await repo.weather.store(store());
    const next = store({
      fetchedAt: T0 + H,
      payload: payload({
        hours: [hour(T0 + H, { temp_c: 28 })],
        days: [day(1)],
      }),
    });
    expect(await repo.weather.store(next)).toBe("stored");
    expect((await rawRows()).results).toHaveLength(1);
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: new Date(T0 + H),
      payload: next.payload,
      lastAttemptAt: new Date(T0 + H),
      status: "ok",
      failureReason: null,
    });
  });

  it("stores the largest payload the schema accepts: 192 hours and 8 days", async () => {
    const biggest: WeatherPayload = {
      hours: Array.from({ length: 192 }, (_, i) => hour(T0 + i * H)),
      days: Array.from({ length: 8 }, (_, i) => day(i)),
    };
    expect(weatherPayloadSchema.safeParse(biggest).success).toBe(true);
    expect(await repo.weather.store(store({ payload: biggest }))).toBe(
      "stored",
    );
    expect(await repo.weather.get()).toMatchObject({ payload: biggest });
  });

  it("an equal replay is superseded and leaves the row byte-identical", async () => {
    await repo.weather.store(store());
    const before = await snapshot();
    expect(await repo.weather.store(store())).toBe("superseded");
    expect(await snapshot()).toBe(before);
  });

  it("an older fetch never replaces a newer one", async () => {
    const newer = store({
      fetchedAt: T0 + 10_000,
      payload: payload({ hours: [hour(T0, { temp_c: 9 })] }),
    });
    await repo.weather.store(newer);
    const before = await snapshot();
    expect(await repo.weather.store(store())).toBe("superseded");
    expect(await snapshot()).toBe(before);
    expect(await repo.weather.get()).toMatchObject({
      fetchedAt: new Date(T0 + 10_000),
      payload: newer.payload,
      status: "ok",
    });
  });

  it("a newer fetch after a failure is stored and marks the source ok again", async () => {
    await repo.weather.store(store());
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + H,
      reason: "timeout",
    });
    const next = store({
      fetchedAt: T0 + 2 * H,
      payload: payload({ hours: [hour(T0 + 2 * H, { temp_c: 25 })] }),
    });
    expect(await repo.weather.store(next)).toBe("stored");
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: new Date(T0 + 2 * H),
      payload: next.payload,
      lastAttemptAt: new Date(T0 + 2 * H),
      status: "ok",
      failureReason: null,
    });
  });

  it("a late success whose fetch is newer than the stored forecast replaces it", async () => {
    // Run A fetched at T0 and hung; run B failed at T0 + 3h; then A's answer
    // arrives, fetched at T0 + 2h. It is the newest good forecast, so it is
    // stored. What that does to the attempt's own fields (status, reason,
    // last_attempt_at) is the store's call: failures are ordered against
    // attempts and fetches against fetches, and nothing here depends on it.
    await repo.weather.store(store());
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + 3 * H,
      reason: "timeout",
    });
    const late = store({
      fetchedAt: T0 + 2 * H,
      payload: payload({ hours: [hour(T0 + 2 * H, { temp_c: 27 })] }),
    });
    expect(await repo.weather.store(late)).toBe("stored");
    expect(await repo.weather.get()).toMatchObject({
      fetchedAt: new Date(T0 + 2 * H),
      payload: late.payload,
    });
    expect((await rawRows()).results).toHaveLength(1);
  });

  it("rejects bad input before any statement, and stores nothing", async () => {
    const { statements, r } = await recordingRepo();
    const biggest = Array.from({ length: 193 }, (_, i) => hour(T0 + i * H));
    const bad: [string, () => Promise<unknown>][] = [
      ["no source", () => r.weather.store(store({ source: "" }))],
      ["a blank source", () => r.weather.store(store({ source: "   " }))],
      ["fetchedAt 0", () => r.weather.store(store({ fetchedAt: 0 }))],
      ["fetchedAt negative", () => r.weather.store(store({ fetchedAt: -1 }))],
      [
        "fetchedAt NaN",
        () => r.weather.store(store({ fetchedAt: Number.NaN })),
      ],
      [
        "fetchedAt infinite",
        () => r.weather.store(store({ fetchedAt: Infinity })),
      ],
      [
        "fetchedAt fractional",
        () => r.weather.store(store({ fetchedAt: 1.5 })),
      ],
      [
        "fetchedAt as text",
        () => r.weather.store(store({ fetchedAt: "1" as never })),
      ],
      [
        "hours newest first",
        () =>
          r.weather.store(
            store({ payload: payload({ hours: [hour(T0 + H), hour(T0)] }) }),
          ),
      ],
      [
        "an hour off the hour",
        () =>
          r.weather.store(
            store({ payload: payload({ hours: [hour(T0 + 600_000)] }) }),
          ),
      ],
      [
        "193 hours",
        () => r.weather.store(store({ payload: payload({ hours: biggest }) })),
      ],
      [
        "9 days",
        () =>
          r.weather.store(
            store({
              payload: payload({
                days: Array.from({ length: 9 }, (_, i) => day(i)),
              }),
            }),
          ),
      ],
      [
        "no hours",
        () => r.weather.store(store({ payload: payload({ hours: [] }) })),
      ],
      [
        "humidity 101",
        () =>
          r.weather.store(
            store({ payload: withHour({ humidity: 101 }) as WeatherPayload }),
          ),
      ],
      [
        "an unknown key",
        () =>
          r.weather.store(
            store({
              payload: withHour({ temperature_2m: 31.2 }) as WeatherPayload,
            }),
          ),
      ],
      [
        "the provider's own shape",
        () =>
          r.weather.store(
            store({ payload: { hourly: {}, daily: {} } as never }),
          ),
      ],
      [
        "no payload",
        () => r.weather.store(store({ payload: undefined as never })),
      ],
    ];
    for (const [why, call] of bad) {
      statements.length = 0;
      await expect(call(), why).rejects.toThrow(RangeError);
      expect(statements, why).toEqual([]);
    }
    expect((await rawRows()).results).toEqual([]);
  });
});

describe("weather.recordFailure", () => {
  it("before any success, opens the row with payload and fetched_at null", async () => {
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "http 429",
    });
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: null,
      payload: null,
      lastAttemptAt: new Date(T0),
      status: "failed",
      failureReason: "http 429",
    });
  });

  it("keeps the last good payload and fetched_at byte for byte, and marks the attempt failed", async () => {
    await repo.weather.store(store());
    const good = (await rawRows()).results[0];
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + H,
      reason: "timeout",
    });
    const after = (await rawRows()).results[0];
    expect(after?.payload).toBe(good?.payload);
    expect(after?.fetched_at).toBe(good?.fetched_at);
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: new Date(T0),
      payload: payload(),
      lastAttemptAt: new Date(T0 + H),
      status: "failed",
      failureReason: "timeout",
    });
  });

  it("an older failure never overwrites a newer attempt", async () => {
    await repo.weather.store(store({ fetchedAt: T0 + 10_000 }));
    const before = await snapshot();
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "timeout",
    });
    expect(await snapshot()).toBe(before);
    expect(await repo.weather.get()).toMatchObject({
      status: "ok",
      failureReason: null,
      lastAttemptAt: new Date(T0 + 10_000),
    });
  });

  it("a failure at the same instant as the success is not newer: the row is byte-identical", async () => {
    await repo.weather.store(store());
    const before = await snapshot();
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "timeout",
    });
    expect(await snapshot()).toBe(before);
  });

  it("an equal failure is a replay: the row is byte-identical", async () => {
    const failure = { source: "prov", attemptAt: T0 + H, reason: "timeout" };
    await repo.weather.recordFailure(failure);
    const before = await snapshot();
    await repo.weather.recordFailure(failure);
    expect(await snapshot()).toBe(before);
  });

  it("a newer failure replaces the reason and the attempt", async () => {
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "timeout",
    });
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + H,
      reason: "bad answer",
    });
    expect(await repo.weather.get()).toEqual({
      destinationId: "d-a",
      source: "prov",
      fetchedAt: null,
      payload: null,
      lastAttemptAt: new Date(T0 + H),
      status: "failed",
      failureReason: "bad answer",
    });
  });

  it("a superseded older store does not clear a newer failure", async () => {
    await repo.weather.store(store());
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + 3 * H,
      reason: "timeout",
    });
    const before = await snapshot();
    expect(await repo.weather.store(store())).toBe("superseded");
    expect(await snapshot()).toBe(before);
  });

  it("rejects bad input before any statement, and writes nothing", async () => {
    const { statements, r } = await recordingRepo();
    const failure =
      (over: Partial<Parameters<Repository["weather"]["recordFailure"]>[0]>) =>
      () =>
        r.weather.recordFailure({
          source: "prov",
          attemptAt: T0,
          reason: "timeout",
          ...over,
        });
    const bad: [string, () => Promise<unknown>][] = [
      ["no source", failure({ source: "" })],
      ["a blank source", failure({ source: "   " })],
      ["attemptAt 0", failure({ attemptAt: 0 })],
      ["attemptAt negative", failure({ attemptAt: -1 })],
      ["attemptAt NaN", failure({ attemptAt: Number.NaN })],
      ["attemptAt infinite", failure({ attemptAt: Infinity })],
      ["attemptAt fractional", failure({ attemptAt: 1.5 })],
      ["attemptAt as text", failure({ attemptAt: "1" as never })],
      ["no reason", failure({ reason: "" })],
      ["a reason over 200 characters", failure({ reason: "r".repeat(201) })],
      ["a reason that is not text", failure({ reason: 5 as never })],
    ];
    for (const [why, call] of bad) {
      statements.length = 0;
      await expect(call(), why).rejects.toThrow(RangeError);
      expect(statements, why).toEqual([]);
    }
    expect((await rawRows()).results).toEqual([]);
  });
});

describe("one destination's forecast is its own", () => {
  it("a destination reads its own row, or nothing: never another destination's", async () => {
    const { b, repoB } = await other();
    await seedRows(d1, b, "weatherForecasts", [rowB()]);
    expect(await repo.weather.get()).toBeNull();
    expect(await repoB.weather.get()).toMatchObject({
      destinationId: "d-b",
      source: "seed-b",
      payload: rowB().payload,
    });
    await repo.weather.store(store());
    expect(await repo.weather.get()).toMatchObject({
      destinationId: "d-a",
      source: "prov",
      payload: payload(),
    });
    expect(await repoB.weather.get()).toMatchObject({
      destinationId: "d-b",
      source: "seed-b",
    });
  });

  it("writes in A never touch B's row, and writes in B never touch A's", async () => {
    const { repoB } = await other();
    await repo.weather.store(store());
    await repoB.weather.store(
      store({
        source: "seed-b",
        payload: payload({ hours: [hour(T0, { temp_c: 1 })] }),
      }),
    );
    const rowOf = async (id: "d-a" | "d-b") =>
      JSON.stringify(
        (await rawRows()).results.find((row) => row.destination_id === id),
      );

    // Each half also proves the writes landed in their own row, so "the other
    // row is unchanged" cannot pass because nothing was written at all.
    const oldA = await rowOf("d-a");
    const beforeB = await rowOf("d-b");
    await repo.weather.store(store({ fetchedAt: T0 + H }));
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + 2 * H,
      reason: "timeout",
    });
    expect(await rowOf("d-b")).toBe(beforeB);
    expect(await rowOf("d-a")).not.toBe(oldA);

    const beforeA = await rowOf("d-a");
    const oldB = await rowOf("d-b");
    await repoB.weather.store(
      store({ source: "seed-b", fetchedAt: T0 + 100 * H }),
    );
    await repoB.weather.recordFailure({
      source: "seed-b",
      attemptAt: T0 + 101 * H,
      reason: "timeout",
    });
    expect(await rowOf("d-a")).toBe(beforeA);
    expect(await rowOf("d-b")).not.toBe(oldB);
  });

  it("a newer forecast in B never supersedes A's store", async () => {
    const { b } = await other();
    const newer = T0 + 100_000;
    await seedRows(d1, b, "weatherForecasts", [
      rowB({ fetchedAt: new Date(newer), lastAttemptAt: new Date(newer) }),
    ]);
    expect(await repo.weather.store(store())).toBe("stored");
    expect(await repo.weather.get()).toMatchObject({
      destinationId: "d-a",
      fetchedAt: new Date(T0),
    });
  });

  it("a newer attempt in B never stops A from recording its failure", async () => {
    const { b } = await other();
    await seedRows(d1, b, "weatherForecasts", [
      rowB({ lastAttemptAt: new Date(T0 + 100 * H) }),
    ]);
    await repo.weather.store(store());
    await repo.weather.recordFailure({
      source: "prov",
      attemptAt: T0 + H,
      reason: "timeout",
    });
    expect(await repo.weather.get()).toMatchObject({
      destinationId: "d-a",
      status: "failed",
      failureReason: "timeout",
      lastAttemptAt: new Date(T0 + H),
    });
  });
});

describe("every weather statement is one scoped statement", () => {
  it("get, store and recordFailure each prepare one statement that binds this destination: no read before a write", async () => {
    const { statements, r } = await recordingRepo();
    const run = async (call: () => Promise<unknown>) => {
      statements.length = 0;
      await call();
      return statements;
    };

    const read = await run(() => r.weather.get());
    const stored = await run(() => r.weather.store(store()));
    const failed = await run(() =>
      r.weather.recordFailure({
        source: "prov",
        attemptAt: T0 + H,
        reason: "timeout",
      }),
    );

    for (const [name, prepared] of [
      ["get", read],
      ["store", stored],
      ["recordFailure", failed],
    ] as const) {
      expect(prepared, name).toHaveLength(1);
      expect(prepared[0]?.sql, name).toContain("weather_forecasts");
      expect(prepared[0]?.sql, name).toContain("destination_id");
      expect(prepared[0]?.values, name).toContain("d-a");
    }
    // The ordering guards live in the write itself, never in a read the write
    // cannot trust: an upsert whose update is conditional.
    for (const [name, prepared] of [
      ["store", stored],
      ["recordFailure", failed],
    ] as const) {
      expect(prepared[0]?.sql, name).toMatch(
        /ON CONFLICT\s*\([^)]*destination_id[^)]*\)\s*DO UPDATE SET .*\bWHERE\b/is,
      );
    }
    // What the three statements wrote and read.
    expect(await r.weather.get()).toMatchObject({
      status: "failed",
      payload: payload(),
    });
  });
});
