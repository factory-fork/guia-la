import { describe, expect, it } from "vitest";

import { isBlank } from "./text";

describe("isBlank", () => {
  it("treats empty and whitespace-only text as blank", () => {
    expect(isBlank("")).toBe(true);
    expect(isBlank(" \t\n\u00a0")).toBe(true);
  });

  it("treats invisible format characters as blank", () => {
    expect(isBlank("\u200b")).toBe(true);
    expect(isBlank("\u2060")).toBe(true);
    expect(isBlank(" \u200b\u00a0")).toBe(true);
  });

  it("keeps text with any visible character non-blank", () => {
    expect(isBlank("\u200ba")).toBe(false);
    expect(isBlank("\u200d\ud83d\udc69\u200d\ud83d\udcbb")).toBe(false);
    expect(isBlank("a")).toBe(false);
  });
});
