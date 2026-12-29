import { describe, expect, it } from "vitest";

import en from "../locales/en.json";
import { catalogT } from "./catalog-t";
import { stillToCome, timeLeft } from "./time-left";

/** Failure class served: a countdown that promises more time than there is. */
const t = catalogT(en);
const BOAT = "2026-12-06T17:00:00.000Z";

describe("timeLeft", () => {
  it.each([
    ["2026-12-06T14:25:00Z", "in 2 h 35 min"],
    ["2026-12-06T16:20:01Z", "in 39 min"],
    ["2026-12-06T16:59:01Z", "leaving now"],
  ])("at %s says %s", (now, says) => {
    expect(timeLeft(BOAT, Date.parse(now), t)).toBe(says);
  });
});

describe("while the time is unknown", () => {
  it("counts nothing and leaves no boat out", () => {
    expect(timeLeft(BOAT, null, t)).toBe("");
    expect(stillToCome([{ departs_at: BOAT }], null)).toHaveLength(1);
  });
});

describe("stillToCome", () => {
  it("keeps a boat until the instant it leaves", () => {
    const boats = [{ departs_at: BOAT }];
    expect(stillToCome(boats, Date.parse(BOAT))).toHaveLength(1);
    expect(stillToCome(boats, Date.parse(BOAT) + 1)).toHaveLength(0);
  });
});
