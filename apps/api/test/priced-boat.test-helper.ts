// TEST-ONLY: the API's own answer to a route detail request that carries
// prices, for a suite that hands a real response to something else (the
// previous release's offline worker, in tools/offline/offline.test.ts).
import { seedRows } from "@guia-la/db/test-support";

import { routeIdOf } from "../src/boat-schedules";
import { world } from "./seed.test-helper";

/**
 * GET .../boats/routes/:id?details=1 for a schedule with every day rate, at
 * 09:00 UTC on Thursday 2026-12-24 (06:00 in Belem, before its 07:00 boat):
 * status, headers and body as a visitor's worker gets them, prices included.
 */
export async function pricedRouteAnswer() {
  const w = await world({ now: () => new Date("2026-12-24T09:00:00Z") });
  await seedRows(w.stand, w.a, "boatSchedules", [
    {
      id: "priced-answer",
      routeFrom: "Priced Pier",
      routeTo: "Priced Island",
      operator: "Priced Ferry",
      daysOfWeek: 127,
      departures: ["07:00"],
      exceptions: [],
      validFrom: "2026-12-01",
      validUntil: "2026-12-31",
      source: "Fare office",
      sourceUrl: "https://example.invalid/priced",
      checkedAt: new Date("2026-12-02T00:00:00Z"),
      license: "CC0-1.0",
      status: "published",
      details: {
        kind: "regular",
        crossingMinutes: 30,
        payments: ["pix"],
        fares: {
          source: "Fare office",
          checkedAt: "2026-12-01",
          validUntil: "2026-12-31",
          holidayCoverage: { from: "2026-12-01", until: "2026-12-31" },
          holidayDates: ["2026-12-25"],
          rates: { weekday: 101, saturday: 202, sunday: 303, holiday: 404 },
        },
      },
    },
  ]);
  const url =
    "/v1/destinations/cotijuba/boats/routes/" +
    (await routeIdOf("Priced Pier", "Priced Island")) +
    "?details=1";
  const response = await w.get(url);
  if (response.status !== 200) {
    throw new Error("priced route answer: HTTP " + response.status);
  }
  return { url, response, get: w.get };
}
