import { describe, expect, it } from "vitest";

import * as distanceMath from "./nearby";

// The red test names the API it wants before it exists (repo convention).
const { nearby } = distanceMath;
const nearestFirst = (
  distanceMath as typeof distanceMath & {
    nearestFirst: <T extends { location: { lat: number; lng: number } }>(
      position: { lat: number; lng: number },
      places: readonly T[],
      at?: (item: T) => { lat: number; lng: number },
    ) => T[];
  }
).nearestFirst;

const at = (id: string, lat: number, lng: number) => ({
  id,
  location: { lat, lng },
});
const here = at("here", -1.25, -48.55);

describe("nearby", () => {
  it("gives the nearest first, and never the place itself", () => {
    const places = [
      at("far", -1.2, -48.55),
      here,
      at("near", -1.251, -48.55),
      at("next", -1.25, -48.56),
    ];
    expect(nearby(here, places).map(({ id }) => id)).toEqual(["near", "next"]);
    expect(places[0]?.id).toBe("far");
  });

  it("counts a degree east as shorter the further it is from the equator", () => {
    const north = at("here", 60, 10);
    const places = [at("up", 60.7, 10), at("east", 60, 11)];
    expect(nearby(north, places).map(({ id }) => id)).toEqual(["east", "up"]);
  });
});

describe("nearestFirst", () => {
  it("puts the nearest first and keeps every place", () => {
    const places = [
      at("far", -1.2, -48.55),
      at("next", -1.25, -48.56),
      at("near", -1.251, -48.55),
    ];
    expect(nearestFirst(here.location, places).map(({ id }) => id)).toEqual([
      "near",
      "next",
      "far",
    ]);
    // The caller's list is not reordered in place.
    expect(places.map(({ id }) => id)).toEqual(["far", "next", "near"]);
  });

  it("measures the short way around the world for a visitor far away", () => {
    // Going east over the date line, the western place comes first.
    const visitor = { lat: -1.25, lng: 179 };
    const places = [at("east", -1.25, -48.54), at("west", -1.25, -48.56)];
    expect(nearestFirst(visitor, places).map(({ id }) => id)).toEqual([
      "west",
      "east",
    ]);
  });

  it("keeps the list's own order between places equally far", () => {
    const places = [
      at("east", -1.25, -48.54),
      at("near", -1.251, -48.55),
      at("west", -1.25, -48.56),
    ];
    expect(nearestFirst(here.location, places).map(({ id }) => id)).toEqual([
      "near",
      "east",
      "west",
    ]);
  });
});
