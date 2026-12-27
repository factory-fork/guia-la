import { describe, expect, it } from "vitest";

import {
  dayIn,
  hourIn,
  nextByRoute,
  ranOut,
  riverStrip,
  timeLeft,
} from "./river-day";

/**
 * Failure classes served: a home page that shows a boat that has left, counts
 * down to the wrong minute, or draws another day's boats or an invented tide.
 */

// 14:20 in Belém (UTC-3).
const NOW = Date.parse("2026-12-27T17:20:00Z");
const boat = (
  local_time: string,
  route_from = "Cotijuba",
  day: "today" | "tomorrow" = "today",
) => ({
  route_from,
  route_to: route_from === "Cotijuba" ? "Icoaraci" : "Cotijuba",
  local_time,
  day,
  departs_at: new Date(
    Date.parse(`2026-12-${day === "today" ? 27 : 28}T${local_time}:00-03:00`),
  ).toISOString(),
});
const tide = (local_time: string, turn?: "high" | "low") => ({
  at: new Date(Date.parse(`2026-12-27T${local_time}:00-03:00`)).toISOString(),
  local_time,
  height_m: 3,
  ...(turn && { turn }),
});

describe("nextByRoute", () => {
  it("gives the next boat each way, the ones leaving the island first", () => {
    const next = nextByRoute(
      [
        boat("14:30", "Icoaraci"),
        boat("14:00"),
        boat("16:00"),
        boat("15:00"),
        boat("15:00", "Icoaraci"),
      ],
      NOW,
      "Cotijuba",
    );
    expect(next.map((b) => [b.route_from, b.local_time])).toEqual([
      ["Cotijuba", "15:00"],
      ["Icoaraci", "14:30"],
    ]);
  });

  it("gives nothing once the last boat has left", () => {
    expect(nextByRoute([boat("14:00")], NOW, "Cotijuba")).toEqual([]);
  });
});

describe("a pier named in full", () => {
  const named = (time: string, from: string, to: string) => ({
    ...boat(time),
    route_from: from,
    route_to: to,
  });
  const boats = [
    named("14:30", "Icoaraci", "Trapiche de Cotijuba"),
    named("15:00", "Trapiche de Cotijuba", "Icoaraci"),
  ];

  it("still counts as leaving the island", () => {
    const next = nextByRoute(boats, NOW, "Cotijuba");
    expect(next.map((b) => b.local_time)).toEqual(["15:00", "14:30"]);
    const strip = riverStrip({
      now: NOW,
      timeZone: "America/Belem",
      from: "Cotijuba",
      departures: boats,
      points: [],
    });
    expect(strip?.boats.map((b) => b.time)).toEqual(["15:00"]);
  });
});

describe("ranOut", () => {
  it("is true once the last boat we know of one way has left", () => {
    const boats = [boat("14:00", "Icoaraci"), boat("15:00")];
    expect(ranOut(boats, Date.parse("2026-12-27T16:00:00Z"))).toBe(false);
    expect(ranOut(boats, NOW)).toBe(true);
    expect(ranOut([], NOW)).toBe(false);
  });
});

describe("dayIn", () => {
  it("changes at the island's midnight", () => {
    const at = (iso: string) => dayIn("America/Belem", Date.parse(iso));
    expect(at("2026-12-28T02:59:59Z")).toBe("2026-12-27");
    expect(at("2026-12-28T03:00:00Z")).toBe("2026-12-28");
  });
});

describe("timeLeft", () => {
  it.each([
    ["2026-12-27T18:00:00Z", { hours: 0, minutes: 40 }],
    ["2026-12-27T17:20:59Z", { hours: 0, minutes: 0 }],
    ["2026-12-27T19:25:30Z", { hours: 2, minutes: 5 }],
    ["2026-12-27T17:00:00Z", { hours: 0, minutes: 0 }],
  ])("%s", (at, left) => expect(timeLeft(at, NOW)).toEqual(left));
});

describe("hourIn", () => {
  it("reads the destination's clock, not the phone's", () => {
    expect(hourIn("America/Belem", NOW)).toBeCloseTo(14 + 1 / 3);
    expect(hourIn("America/Belem", Date.parse("2026-12-27T03:00:00Z"))).toBe(0);
  });
});

describe("riverStrip", () => {
  const strip = (over: Partial<Parameters<typeof riverStrip>[0]> = {}) =>
    riverStrip({
      now: NOW,
      timeZone: "America/Belem",
      from: "Cotijuba",
      departures: [
        boat("14:00"),
        boat("15:00"),
        boat("15:30"),
        boat("18:30"),
        boat("17:20", "Icoaraci"),
        boat("07:00", "Cotijuba", "tomorrow"),
      ],
      points: [tide("11:40", "low"), tide("17:30", "high"), tide("18:00")],
      ...over,
    });

  it("shows what is left today of the boats leaving the island", () => {
    const shown = strip();
    expect(shown?.boats.map((b) => [b.time, b.label])).toEqual([
      ["15:00", true],
      ["15:30", false],
      ["18:30", true],
    ]);
    expect(shown?.boats[0]?.at).toBeCloseTo((15 - 13.8333) / 10, 3);
    expect(shown?.now).toBeCloseTo(0.05, 3);
  });

  it("marks only published highs and lows, never a height between them", () => {
    expect(strip()?.tides).toEqual([
      { time: "17:30", at: expect.closeTo(0.3667, 3), turn: "high" },
    ]);
  });

  it("ends at midnight late in the day", () => {
    const late = strip({ now: Date.parse("2026-12-27T21:00:00Z") });
    expect([late?.start, late?.end]).toEqual([14, 24]);
    expect(late?.now).toBeCloseTo(0.4);
  });

  it("is not drawn when nothing is left today", () => {
    expect(strip({ now: Date.parse("2026-12-28T02:58:00Z") })).toBeNull();
  });
});
