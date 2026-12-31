// How the launch commands mark the version they put online.
import { describe, expect, it } from "vitest";

import { commitMarker } from "./checkout";

describe("commitMarker", () => {
  it("uses the commit itself for a clean clone", () => {
    expect(
      commitMarker("abc123", false, new Date("2026-12-29T12:00:00Z")),
    ).toBe("abc123");
  });

  it("gives each launch from a dirty clone its own marker", () => {
    const first = commitMarker(
      "abc123",
      true,
      new Date("2026-12-29T12:00:00Z"),
    );
    const second = commitMarker(
      "abc123",
      true,
      new Date("2026-12-29T12:01:00Z"),
    );
    expect(first).not.toBe(second);
    expect(first).toMatch(/^abc123-changed-\d{17}$/);
  });
});
