import { describe, expect, it } from "vitest";

import { tideDataSchema } from "./tides";

const point = {
  at: "2027-10-01T04:20:00.000Z",
  local_time: "01:20",
  height_m: 1.18,
  turn: "low" as const,
};

const tableAnswer = {
  data_available: true as const,
  timezone: "America/Belem",
  local_date: "2027-10-01",
  source: "marinha-chm-2027",
  station_id: "ilha-do-mosqueiro",
  series: {
    fetched_at: "2026-12-26T12:00:00.000Z",
    valid_from: "2027-10-01T03:00:00.000Z",
    valid_until: "2027-11-01T02:59:59.000Z",
  },
  table: {
    station: "Ilha do Mosqueiro",
    publisher: "Marinha do Brasil",
    url: "https://example.invalid/tables",
    license: "CC BY-ND 3.0",
    license_url: "https://example.invalid/license",
  },
  points: [point],
};

describe("tideDataSchema", () => {
  it("still parses an old table answer without next_day_tide", () => {
    const parsed = tideDataSchema.safeParse(tableAnswer);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it("parses a table answer carrying the next day's first tide", () => {
    const parsed = tideDataSchema.safeParse({
      ...tableAnswer,
      next_day_tide: {
        ...point,
        at: "2027-10-02T04:20:00.000Z",
        local_time: "01:20",
      },
    });
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    if (!parsed.success || !parsed.data.data_available) return;
    expect(
      (parsed.data as unknown as { next_day_tide?: unknown }).next_day_tide,
    ).toEqual({
      ...point,
      at: "2027-10-02T04:20:00.000Z",
      local_time: "01:20",
    });
  });
});
