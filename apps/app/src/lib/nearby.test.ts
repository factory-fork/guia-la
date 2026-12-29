import { describe, expect, it } from "vitest";

import { nearby } from "./nearby";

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
