// GET /v1/destinations/:slug/boats/next?provenance=1 (08-3a). Each departure
// carries the source, source URL, checked-at and license of the published
// schedule it came from. Without the flag the wire shape is unchanged, so a
// strict client built against the 07-4b schema keeps parsing it.
import {
  boatProvenanceResponseSchema,
  boatResponseSchema,
} from "@guia-la/contracts";
import { seedDestination, seedRows } from "@guia-la/db/test-support";
import { describe, expect, it, vi } from "vitest";

import { world } from "./seed.test-helper";
import { pricedRouteAnswer } from "./priced-boat.test-helper";

// JSON.parse is typed loosely on purpose: bodies are asserted field by field.
type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/boats/next";
const PROVENANCE_KEYS = ["source", "source_url", "checked_at", "license"];

const get = async (path: string, iso?: string) => {
  const w = await world(iso === undefined ? {} : { now: () => new Date(iso) });
  const res = await w.get(path);
  return { res, body: (await res.json()) as Body };
};

describe("boats/next provenance", () => {
  it("without the flag the default shape is unchanged and strict", async () => {
    const { res, body } = await get(BASE);
    expect(res.status).toBe(200);
    const parsed = boatResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data.departures.length).toBeGreaterThan(0);
    for (const d of body.data.departures) {
      for (const key of PROVENANCE_KEYS) expect(d).not.toHaveProperty(key);
    }
  });

  it("with ?provenance=1 each departure carries its schedule's provenance", async () => {
    const { res, body } = await get(BASE + "?provenance=1");
    expect(res.status).toBe(200);
    const parsed = boatProvenanceResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data.departures[0]).toMatchObject({
      schedule_id: "ba-1",
      source: "seed-A",
      source_url: "https://example.invalid/A",
      checked_at: "2026-11-01T00:00:00.000Z",
      license: "CC-BY-4.0",
    });
    // The opt-in body is not the default shape: a strict old client sees
    // the flag it did not send, never extra keys it did not ask for.
    expect(boatResponseSchema.safeParse(body).success).toBe(false);
  });

  it("two schedules keep their own provenance, never the first one's", async () => {
    const w = await world();
    await seedRows(w.stand, w.a, "boatSchedules", [
      {
        id: "ba-2",
        routeFrom: "SEED-A island",
        routeTo: "SEED-A pier",
        operator: "SEED-A other op",
        daysOfWeek: 127,
        departures: ["10:15"],
        exceptions: [],
        validFrom: "2026-01-05",
        validUntil: "2026-12-31",
        source: "seed-A-other",
        sourceUrl: "https://example.invalid/A-other",
        checkedAt: new Date("2026-10-15T12:00:00.000Z"),
        license: "CC0-1.0",
        status: "published",
      },
    ]);
    const res = await w.get(BASE + "?provenance=1&limit=20");
    const body = boatProvenanceResponseSchema.parse(await res.json());
    if (!body.data.data_available) throw new Error("unreachable");
    const ids = new Set(body.data.departures.map((d) => d.schedule_id));
    expect(ids).toEqual(new Set(["ba-1", "ba-2"]));
    for (const d of body.data.departures) {
      if (d.schedule_id === "ba-2") {
        expect(d).toMatchObject({
          source: "seed-A-other",
          source_url: "https://example.invalid/A-other",
          checked_at: "2026-10-15T12:00:00.000Z",
          license: "CC0-1.0",
        });
      } else {
        expect(d).toMatchObject({ source: "seed-A", license: "CC-BY-4.0" });
      }
    }
  });

  it("another destination's provenance never appears", async () => {
    const { body } = await get(
      "/v1/destinations/serra/boats/next?provenance=1",
    );
    const parsed = boatProvenanceResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data.departures.length).toBeGreaterThan(0);
    for (const d of parsed.data.departures) expect(d.source).toBe("seed-B");
    expect(JSON.stringify(body)).not.toContain("seed-A");
  });

  it("an unavailable answer with the flag has no departures and parses", async () => {
    const { body } = await get(BASE + "?provenance=1", "2027-03-01T12:00:00Z");
    const parsed = boatProvenanceResponseSchema.parse(body);
    expect(parsed.data).toMatchObject({
      data_available: false,
      reason: "schedule_expired",
      departures: [],
    });
  });

  it("a schedule whose stored provenance fails the contract is left out, not a 500", async () => {
    // The database's URL check accepts "https://%20" (columns.ts says so);
    // the contract's z.url() does not.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const w = await world();
    await seedRows(w.stand, w.a, "boatSchedules", [
      {
        id: "ba-bad-url",
        routeFrom: "SEED-A bad pier",
        routeTo: "SEED-A bad island",
        operator: "SEED-A bad op",
        daysOfWeek: 127,
        departures: ["10:15"],
        exceptions: [],
        validFrom: "2026-01-05",
        validUntil: "2026-12-31",
        source: "seed-A-bad",
        sourceUrl: "https://%20",
        checkedAt: new Date("2026-10-15T12:00:00.000Z"),
        license: "CC0-1.0",
        status: "published",
      },
    ]);
    const res = await w.get(BASE + "?provenance=1&limit=20");
    expect(res.status).toBe(200);
    const body = boatProvenanceResponseSchema.parse(await res.json());
    if (!body.data.data_available) throw new Error("unreachable");
    const ids = new Set(body.data.departures.map((d) => d.schedule_id));
    expect(ids).toEqual(new Set(["ba-1"]));
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ category: "contract_violation" }),
    );
    spy.mockRestore();
  });

  it("with no schedule carrying valid provenance the answer is schedule_invalid", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const w = await world();
    const fresh = await seedDestination(w.stand, {
      id: "d-bad",
      slug: "so-ruins",
      name: "SEED-BAD destination",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    await seedRows(w.stand, fresh, "boatSchedules", [
      {
        id: "bad-only",
        routeFrom: "SEED-BAD pier",
        routeTo: "SEED-BAD island",
        operator: "SEED-BAD op",
        daysOfWeek: 127,
        departures: ["10:15"],
        exceptions: [],
        validFrom: "2026-01-05",
        validUntil: "2026-12-31",
        source: "seed-bad",
        sourceUrl: "https://%20",
        checkedAt: new Date("2026-10-15T12:00:00.000Z"),
        license: "CC0-1.0",
        status: "published",
      },
    ]);
    const only = await w.get(
      "/v1/destinations/so-ruins/boats/next?provenance=1",
    );
    expect(only.status).toBe(200);
    expect(
      boatProvenanceResponseSchema.parse(await only.json()).data,
    ).toMatchObject({
      data_available: false,
      reason: "schedule_invalid",
      departures: [],
    });
    // Without the flag the same row still serves its departure.
    const plain = await w.get("/v1/destinations/so-ruins/boats/next");
    expect(boatResponseSchema.parse(await plain.json()).data).toMatchObject({
      data_available: true,
    });
    spy.mockRestore();
  });

  it.each([
    "?provenance=0",
    "?provenance=true",
    "?provenance=",
    "?provenance=1&provenance=1",
  ])("bad flag %s is 400", async (q) => {
    const { res, body } = await get(BASE + q);
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("bad_request");
  });
});

describe("boat detail negotiation", () => {
  const fareInfo = {
    source: "Fare office",
    checkedAt: "2026-12-01",
    validUntil: "2026-12-31",
  };
  async function priced(day: string) {
    const w = await world({
      now: () => new Date("2026-12-" + day + "T09:00:00Z"),
    });
    await seedRows(w.stand, w.a, "boatSchedules", [
      {
        id: "priced",
        routeFrom: "A",
        routeTo: "B",
        operator: "Ferry",
        daysOfWeek: 127,
        departures: ["07:00"],
        exceptions: [],
        validFrom: "2026-12-01",
        validUntil: "2026-12-31",
        source: "Timetable",
        sourceUrl: "https://example.invalid/A",
        checkedAt: new Date("2026-12-02T00:00:00Z"),
        license: "CC0-1.0",
        status: "published",
        details: {
          kind: "regular",
          crossingMinutes: 30,
          payments: ["pix"],
          fares: {
            ...fareInfo,
            holidayCoverage: { from: "2026-12-01", until: "2026-12-31" },
            holidayDates: ["2026-12-25"],
            rates: { weekday: 101, saturday: 202, sunday: 303, holiday: 404 },
          },
        },
      },
    ]);
    return async (path: string) => {
      const res = await w.get("/v1/destinations/cotijuba/boats/" + path);
      expect(res.status).toBe(200);
      return ((await res.json()) as Body).data;
    };
  }
  it("keeps strict older readers on their original wire format", async () => {
    const read = await priced("24");
    const list = await read("schedules");
    const id = list.routes.find(
      (r: { route_from: string }) => r.route_from === "A",
    ).route_id;
    for (const data of [
      list,
      await read("routes/" + id),
      await read("next"),
      await read("next?provenance=1"),
    ]) {
      expect(JSON.stringify(data)).toContain("priced");
      expect(JSON.stringify(data)).not.toMatch(
        /"(kind|crossingMinutes|payments|fares|fareCentavos|fareInfo)":/,
      );
    }
    const detail = await read("routes/" + id + "?details=1");
    expect(detail.schedules[0].fares).toMatchObject(fareInfo);
    expect(detail.days[0].departures[0]).toMatchObject({
      fareCentavos: 101,
      fareInfo,
    });
  });
  it("lets no cache keep an answer with prices; without them the routes stay public-short", async () => {
    // The previous release's offline worker keeps a public answer and
    // replays it offline once its prices have expired
    // (tools/offline/offline.test.ts runs that worker on this answer).
    const { url, response, get } = await pricedRouteAnswer();
    expect(JSON.stringify(await response.clone().json())).toContain(
      "fareCentavos",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(((await response.json()) as Body).meta.cache).toBe("no-store");

    const next = await get(
      "/v1/destinations/cotijuba/boats/next?provenance=1&details=1",
    );
    expect(next.status).toBe(200);
    expect(next.headers.get("cache-control")).toBe("no-store");
    expect(((await next.json()) as Body).meta.cache).toBe("no-store");

    for (const path of [
      url.slice(0, url.indexOf("?")),
      "/v1/destinations/cotijuba/boats/next?provenance=1",
    ]) {
      const plain = await get(path);
      expect(plain.headers.get("cache-control")).toMatch(
        /^public, max-age=\d+$/,
      );
      expect(((await plain.json()) as Body).meta.cache).toBe("public-short");
    }
  });
  it.each([
    ["24", 101],
    ["25", 404],
    ["26", 202],
    ["27", 303],
  ] as const)(
    "selects the actual sailing rate for December %s",
    async (day, amount) => {
      const read = await priced(day);
      const data = await read("next?provenance=1&details=1");
      expect(data.departures[0]).toMatchObject({
        source: "Timetable",
        fareCentavos: amount,
        fareInfo,
      });
    },
  );
});
