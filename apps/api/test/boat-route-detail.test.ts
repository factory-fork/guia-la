// Pure route-detail projection (08-3a): one route's schedules and the next
// seven local days of service, exceptions applied, computed for an instant in
// the destination's zone. America/Belem is UTC-3 with no DST.
import { boatRouteDataSchema } from "@guia-la/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleContent } from "../../../tools/launch/sample-content";

import * as boats from "../src/boats";

import { routeDetail, routeIdOf } from "../src/boat-schedules";
import type { Provenance } from "../src/boat-schedules";
import type { Schedule } from "../src/boats";

const ZONE = "America/Belem";
const PROV: Provenance = {
  source: "seed",
  source_url: "https://example.invalid/seed",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
};
const sched = (id: string, over: Partial<Schedule> = {}): Schedule => ({
  id,
  routeFrom: "Pier",
  routeTo: "Island",
  operator: "Op " + id,
  daysOfWeek: 31, // Monday to Friday
  departures: ["07:30", "21:30"],
  exceptions: [],
  validFrom: "2026-01-05",
  validUntil: "2026-12-31",
  ...over,
});
const prov = (...ids: string[]) => new Map(ids.map((id) => [id, PROV]));
// Sunday 2026-12-06 09:00 local.
const SUNDAY = new Date("2026-12-06T12:00:00Z");
afterEach(() => {
  vi.restoreAllMocks();
});

const detail = async (
  schedules: Schedule[],
  now = SUNDAY,
  provenance = prov(...schedules.map((s) => s.id)),
) => {
  const r = await routeDetail(schedules, provenance, now, ZONE);
  const wire = { ...r.data, timezone: ZONE };
  expect(boatRouteDataSchema.parse(wire)).toEqual(wire);
  return r;
};

describe("routeDetail", () => {
  it("lists seven local days from today with an honest empty Sunday", async () => {
    const { data } = await detail([sched("a")]);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.route).toEqual({
      route_id: await routeIdOf("Pier", "Island"),
      route_from: "Pier",
      route_to: "Island",
    });
    expect(data.days.map((d) => [d.local_date, d.weekday, d.day])).toEqual([
      ["2026-12-06", "sun", "today"],
      ["2026-12-07", "mon", "tomorrow"],
      ["2026-12-08", "tue", "later"],
      ["2026-12-09", "wed", "later"],
      ["2026-12-10", "thu", "later"],
      ["2026-12-11", "fri", "later"],
      ["2026-12-12", "sat", "later"],
    ]);
    expect(data.days[0]!.departures).toEqual([]);
    expect(data.days[1]!.departures).toEqual([
      {
        schedule_id: "a",
        operator: "Op a",
        local_time: "07:30",
        departs_at: "2026-12-07T10:30:00.000Z",
        departed: false,
      },
      {
        schedule_id: "a",
        operator: "Op a",
        local_time: "21:30",
        departs_at: "2026-12-08T00:30:00.000Z",
        departed: false,
      },
    ]);
  });

  it("marks today's boats that have left and expires at the next one", async () => {
    // Monday 12:00 local: 07:30 has gone, 21:30 is next.
    const now = new Date("2026-12-07T15:00:00Z");
    const { data, validUntil } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(
      data.days[0]!.departures.map((d) => [d.local_time, d.departed]),
    ).toEqual([
      ["07:30", true],
      ["21:30", false],
    ]);
    expect(validUntil.toISOString()).toBe("2026-12-08T00:30:00.000Z");
  });

  it("after the last boat the answer lives to local midnight", async () => {
    // Monday 22:00 local (01:00Z Tuesday): the 21:30 boat has left.
    const now = new Date("2026-12-08T01:00:00Z");
    const { data, validUntil } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.local_date).toBe("2026-12-07");
    expect(data.days[0]!.departures.every((d) => d.departed)).toBe(true);
    expect(validUntil.toISOString()).toBe("2026-12-08T03:00:00.000Z");
  });

  it("21:30 local on 31 Dec is that local day, not 1 Jan", async () => {
    const now = new Date("2027-01-01T00:00:00Z"); // 31 Dec 21:00 local
    const { data } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.days[0]).toMatchObject({
      local_date: "2026-12-31",
      weekday: "thu",
      day: "today",
    });
    expect(data.days[0]!.departures.at(-1)).toMatchObject({
      local_time: "21:30",
      departs_at: "2027-01-01T00:30:00.000Z",
      departed: false,
    });
    // The window ends on 31 Dec: 1 Jan onwards has no service.
    expect(data.days.slice(1).every((d) => d.departures.length === 0)).toBe(
      true,
    );
  });

  it("applies cancelled and added dates and flags those days", async () => {
    const { data } = await detail([
      sched("a", {
        exceptions: [
          { date: "2026-12-07", kind: "cancelled" },
          { date: "2026-12-08", kind: "cancelled", departures: ["07:30"] },
          { date: "2026-12-12", kind: "added", departures: ["10:00"] },
        ],
      }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    const byDate = Object.fromEntries(data.days.map((d) => [d.local_date, d]));
    expect(byDate["2026-12-07"]).toMatchObject({
      exception: true,
      departures: [],
    });
    expect(byDate["2026-12-08"]!.exception).toBe(true);
    expect(byDate["2026-12-08"]!.departures.map((d) => d.local_time)).toEqual([
      "21:30",
    ]);
    expect(byDate["2026-12-12"]!.exception).toBe(true);
    expect(byDate["2026-12-12"]!.departures.map((d) => d.local_time)).toEqual([
      "10:00",
    ]);
    expect(byDate["2026-12-09"]!.exception).toBe(false);
  });

  it("merges schedules in departure order and keeps each operator", async () => {
    const { data } = await detail([
      sched("weekday", { departures: ["09:00"] }),
      sched("daily", { daysOfWeek: 127, departures: ["08:00", "09:00"] }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    expect(
      data.days[1]!.departures.map((d) => [d.local_time, d.schedule_id]),
    ).toEqual([
      ["08:00", "daily"],
      ["09:00", "daily"],
      ["09:00", "weekday"],
    ]);
    expect(data.days[0]!.departures.map((d) => d.schedule_id)).toEqual([
      "daily",
      "daily",
    ]);
  });

  it("an upcoming schedule starts listing on its first valid day", async () => {
    const { data } = await detail([
      sched("later", { validFrom: "2026-12-09", daysOfWeek: 127 }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.schedules[0]!.validity).toBe("upcoming");
    expect(data.days.map((d) => d.departures.length)).toEqual([
      0, 0, 0, 2, 2, 2, 2,
    ]);
  });

  it("every schedule expired is schedule_expired with the route kept", async () => {
    const { data } = await detail([sched("a", { validUntil: "2026-12-05" })]);
    expect(data).toEqual({
      data_available: false,
      reason: "schedule_expired",
      local_date: "2026-12-06",
      valid_until: "2026-12-05",
      route: {
        route_id: await routeIdOf("Pier", "Island"),
        route_from: "Pier",
        route_to: "Island",
      },
    });
  });

  it("schedules without provenance make the route schedule_invalid", async () => {
    const { data } = await detail([sched("a")], SUNDAY, new Map());
    expect(data).toMatchObject({
      data_available: false,
      reason: "schedule_invalid",
      valid_until: null,
    });
  });

  it("converts each local date and time once, however many schedules share it", async () => {
    // Codex review on #166: 1,000 schedules with the same two times did
    // 14,000 conversions where 14 were needed.
    const spy = vi.spyOn(boats, "localInstant");
    const many = Array.from({ length: 1000 }, (_v, i) =>
      sched("s" + String(i).padStart(4, "0"), {
        daysOfWeek: 127,
        departures: ["07:30", "21:30"],
      }),
    );
    const { data } = await routeDetail(
      many,
      prov(...many.map((s) => s.id)),
      SUNDAY,
      ZONE,
    );
    if (!data.data_available) throw new Error("unreachable");
    expect(data.days[1]!.departures).toHaveLength(2000);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(14);
  });
});

describe("checked fares", () => {
  const content = sampleContent(new Date("2026-12-21T12:00:00Z")) as {
    boats: {
      fares: { source: string; checkedAt: string; rates: { saturday: number } };
    }[];
  };
  const sample = content.boats[0]!;
  const read = async (now: string, changes: object = {}) => {
    const details = {
      fares: { ...sample.fares, validUntil: "2026-12-21", ...changes },
    };
    const { data } = await detail(
      [{ ...sched("a"), ...{ details } }],
      new Date(now),
    );
    if (!data.data_available) throw new Error("missing route");
    return data;
  };
  it("keeps a single weekend fare without guessing a weekday", async () => {
    const data = await read("2026-12-21T12:00:00Z");
    expect(data.schedules[0]).toMatchObject({
      fares: { rates: { saturday: expect.any(Number) } },
    });
    expect(data.days[0]!.departures[0]).not.toHaveProperty("fareCentavos");
  });
  it("distinguishes a holiday from a weekday and an unknown calendar", async () => {
    expect(sample.fares).toBeDefined();
    const rates = { holiday: sample.fares.rates.saturday };
    const unknown = await read("2026-12-21T12:00:00Z", {
      rates: { weekday: rates.holiday },
      holidayDates: undefined,
    });
    expect(unknown.days[0]!.departures[0]).not.toHaveProperty("fareCentavos");
    const at = "2026-12-21T12:00:00Z";
    const data = await read(at, { rates, holidayDates: ["2026-12-21"] });
    expect(data.days[0]!.departures[0]).toMatchObject({
      fareCentavos: rates.holiday,
    });
    for (const holidayDates of [undefined, [], ["2026-12-20"]]) {
      const normal = await read(at, { rates, holidayDates });
      expect(normal.days[0]!.departures[0]).not.toHaveProperty("fareCentavos");
    }
  });
  it("drops expired fares exactly at Belém midnight", async () => {
    for (const hour of ["00", "01", "02"]) {
      expect(
        (await read("2026-12-22T" + hour + ":59:59Z")).schedules[0],
      ).toHaveProperty("fares");
    }
    expect(
      (await read("2026-12-22T03:00:00Z")).schedules[0],
    ).not.toHaveProperty("fares");
  });
});

describe("fare review", () => {
  const start = "2026-12-21";
  const sample = sampleContent(new Date(start + "T12:00:00Z")) as {
    boats: { fares: { rates: { saturday: number } } }[];
  };
  const amount = sample.boats[0]!.fares.rates.saturday;
  const coverage = { from: start, until: "2026-12-27" };
  const fares = {
    ...sample.boats[0]!.fares,
    rates: { weekday: amount, saturday: amount },
    holidayDates: ["2026-12-25"],
    validUntil: "2026-12-26",
  };
  const parse = (fields: object) =>
    boats.parseSchedule({
      ...sched("a"),
      details: {
        kind: "fast",
        crossingMinutes: 37,
        payments: ["cash"],
        fares: { ...fares, ...fields },
      },
    })!;
  it("keeps other checked facts and reports invalid stored fare metadata", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const boat = parse({ rates: { weekday: -1 } });
    expect(boat.details).toEqual({
      kind: "fast",
      crossingMinutes: 37,
      payments: ["cash"],
    });
    expect(log).toHaveBeenCalledWith("response field dropped", {
      category: "contract_violation",
      kind: "boat_schedule",
      field: "fares",
    });
  });
  it("withholds ordinary quotes without current, explicit coverage", () => {
    for (const fields of [
      {},
      { holidayDates: ["2025-01-01"] },
      { holidayCoverage: { from: "2026-12-24", until: "2026-12-26" } },
      { holidayCoverage: coverage, holidayDates: [] },
    ]) {
      const boat = parse(fields);
      expect(boat.details?.fares).toBeDefined();
      expect(boats.tripDetails(boat, start, start)).not.toHaveProperty(
        "fareCentavos",
      );
    }
  });
  it("does not quote Christmas as a weekday from last year's holidays", () => {
    const boat = parse({
      holidayCoverage: coverage,
      holidayDates: ["2025-12-25"],
    });
    expect(boat.details?.fares).toBeDefined();
    expect(boats.tripDetails(boat, "2026-12-25", start)).not.toHaveProperty(
      "fareCentavos",
    );
  });
  it("quotes only covered weekdays and weekends through the last valid local day", () => {
    const boat = parse({ holidayCoverage: coverage });
    for (const date of [start, "2026-12-26"])
      expect(boats.tripDetails(boat, date, start)).toHaveProperty(
        "fareCentavos",
        amount,
      );
    expect(boats.tripDetails(boat, "2026-12-25", start)).not.toHaveProperty(
      "fareCentavos",
    );
    expect(
      boats.tripDetails(boat, "2026-12-27", "2026-12-26"),
    ).not.toHaveProperty("fareCentavos");
  });
  it("respects local validity around 21:00 and midnight across a week of expiry dates", () => {
    for (let i = 0; i < 7; i++) {
      const day = boats.addDays(start, i);
      const next = boats.addDays(day, 1);
      const boat = parse({
        rates: {
          weekday: amount,
          saturday: amount,
          sunday: amount,
          holiday: amount,
        },
        holidayCoverage: coverage,
        validUntil: day,
      });
      for (const delta of [-10801, -10800, -10799, -1, 0, 1]) {
        const instant = new Date(
          Date.parse(next + "T03:00:00Z") + delta * 1000,
        );
        const local = boats.localParts(instant, ZONE).date;
        expect(local).toBe(delta < 0 ? day : next);
        expect(boats.tripDetails(boat, local, local)).toHaveProperty(
          "kind",
          "fast",
        );
        expect("fareCentavos" in boats.tripDetails(boat, local, local)).toBe(
          delta < 0,
        );
        expect(boats.tripDetails(boat, next, local)).not.toHaveProperty(
          "fareCentavos",
        );
      }
    }
  });
});

// PR #193: an exception that does not change the day's sailings is not one.
it.each([
  { date: "2026-12-22", kind: "cancelled" },
  { date: "2026-12-21", kind: "cancelled", departures: ["09:00"] },
  { date: "2026-12-21", kind: "added", departures: ["08:00"] },
] satisfies boats.ScheduleException[])(
  "keeps the normal timetable for %j",
  async (entry) => {
    const exception = entry;
    const { data } = await detail(
      [
        sched("a", {
          daysOfWeek: 1,
          departures: ["08:00"],
          validFrom: "2026-12-01",
          exceptions: [exception],
        }),
      ],
      new Date("2026-12-21T12:00:00Z"),
    );
    if (!data.data_available) throw new Error("missing route");
    expect(
      data.days.find((day) => day.local_date === entry.date)?.exception,
    ).toBe(false);
  },
);

// SPEC.md: schedule code needs property tests around 21:00 local (midnight
// UTC) and at the validity edges. Every combination below is checked against
// a rule written from the spec, not from the code: a day is marked only when
// it is inside the validity window and its listed sailings changed.
describe("the exception marker at 21:00 local and at the validity edges", () => {
  const VALID_FROM = "2026-12-08";
  const VALID_UNTIL = "2026-12-10";
  const changes = [
    { name: "cancels the day", kind: "cancelled", changed: true },
    {
      name: "cancels a time that is not listed",
      kind: "cancelled",
      departures: ["09:00"],
      changed: false,
    },
    {
      name: "adds a time already listed",
      kind: "added",
      departures: ["08:00"],
      changed: false,
    },
    {
      name: "adds a new time",
      kind: "added",
      departures: ["09:00"],
      changed: true,
    },
  ] as const;
  // Belem is UTC-3: 21:00 local is 00:00 UTC on the next date.
  const instants = ["00:00", "20:59", "21:00", "23:59"];
  const todays = ["06", "07", "08", "09", "10"].map((d) => "2026-12-" + d);
  // From two days before the window to two days after it.
  const dates = ["06", "07", "08", "09", "10", "11", "12"].map(
    (d) => "2026-12-" + d,
  );

  it.each(changes)("when an exception $name", async (change) => {
    for (const today of todays) {
      for (const time of instants) {
        const now = new Date(`${today}T${time}:00-03:00`);
        for (const date of dates) {
          const entry: boats.ScheduleException = {
            date,
            kind: change.kind,
            ...("departures" in change
              ? { departures: [...change.departures] }
              : {}),
          };
          const { data } = await detail(
            [
              sched("a", {
                daysOfWeek: 127,
                departures: ["08:00", "21:30"],
                validFrom: VALID_FROM,
                validUntil: VALID_UNTIL,
                exceptions: [entry],
              }),
            ],
            now,
          );
          if (!data.data_available) throw new Error("missing route");
          const where = `${today} ${time}, exception on ${date}`;
          expect(data.days[0]!.local_date, where).toBe(today);
          const inWindow = date >= VALID_FROM && date <= VALID_UNTIL;
          expect(
            data.days.filter((d) => d.exception).map((d) => d.local_date),
            where,
          ).toEqual(change.changed && inWindow && date >= today ? [date] : []);
        }
      }
    }
  });

  it("marks a day whose times changed but not their number", async () => {
    const { data } = await detail(
      [
        sched("a", {
          daysOfWeek: 127,
          departures: ["08:00", "21:30"],
          validFrom: VALID_FROM,
          validUntil: VALID_UNTIL,
          exceptions: [
            { date: VALID_UNTIL, kind: "cancelled", departures: ["08:00"] },
            { date: VALID_UNTIL, kind: "added", departures: ["09:00"] },
          ],
        }),
      ],
      new Date(`${VALID_UNTIL}T21:00:00-03:00`),
    );
    if (!data.data_available) throw new Error("missing route");
    const [today] = data.days;
    expect(today!.departures.map((d) => d.local_time)).toEqual([
      "09:00",
      "21:30",
    ]);
    expect(today!.exception).toBe(true);
  });

  it("marks the day when a later schedule on it is the one that changed", async () => {
    const one = { daysOfWeek: 127, departures: ["08:00"] };
    const date = "2026-12-08";
    const { data } = await detail([
      sched("a", {
        ...one,
        exceptions: [{ date, kind: "added", departures: ["08:00"] }],
      }),
      sched("b", { ...one, exceptions: [{ date, kind: "cancelled" }] }),
    ]);
    if (!data.data_available) throw new Error("missing route");
    expect(
      data.days.filter((d) => d.exception).map((d) => d.local_date),
    ).toEqual([date]);
  });
});
