import { describe, expect, it, vi } from "vitest";

// The note locales come from core's one UI_LOCALES tuple. This swaps that
// tuple for a different list before any schema is built, the way adding a
// locale to core changes it: a second list kept in place-details.ts shows up
// here as a note refused in the new locale.
vi.mock("./ui-locales", () => ({ UI_LOCALES: ["en", "it"] }));

import { localizedNoteSchema } from "./place-details.js";

describe("localizedNoteSchema", () => {
  it("takes its locales from core's UI_LOCALES, with no list of its own", () => {
    expect(
      localizedNoteSchema.safeParse({ it: "Vicino alla spiaggia" }).success,
    ).toBe(true);
    expect(
      localizedNoteSchema.safeParse({ "pt-BR": "Perto da praia" }).success,
    ).toBe(false);
  });
});
