// Blank translation fallback (#190): whitespace-only and invisible text must
// fall back to the default locale instead of serving an empty value.
import { describe, expect, it } from "vitest";

import { localize } from "../src/locale";

describe("localize", () => {
  it("falls back to the default locale when the requested translation is only spaces", () => {
    const content = {
      "pt-BR": {
        name: "Praia",
        summary: "Praia calma",
        machineTranslated: false,
      },
      en: {
        name: "  ",
        summary: "Quiet beach",
        machineTranslated: false,
      },
    };

    expect(localize(content, "name", "en", "pt-BR")).toEqual({
      value: "Praia",
      locale: "pt-BR",
      fallback: true,
      machineTranslated: false,
    });
  });

  it("returns null when the default locale text is also blank", () => {
    const content = {
      "pt-BR": {
        name: "   ",
        summary: "Praia calma",
        machineTranslated: false,
      },
      en: {
        name: "  ",
        summary: "Quiet beach",
        machineTranslated: false,
      },
    };

    expect(localize(content, "name", "en", "pt-BR")).toBeNull();
  });

  it("returns non-blank text unchanged, preserving surrounding spaces", () => {
    const content = {
      "pt-BR": {
        name: "Praia",
        summary: "Praia calma",
        machineTranslated: false,
      },
      en: {
        name: "  Beach  ",
        summary: "Quiet beach",
        machineTranslated: false,
      },
    };

    expect(localize(content, "name", "en", "pt-BR")).toEqual({
      value: "  Beach  ",
      locale: "en",
      fallback: false,
      machineTranslated: false,
    });
  });

  it("falls back when the requested translation holds only invisible blank characters", () => {
    const content = {
      "pt-BR": {
        name: "Praia",
        summary: "Praia calma",
        machineTranslated: false,
      },
      en: {
        name: "\u00a0\u200b\u2800",
        summary: "Quiet beach",
        machineTranslated: false,
      },
    };

    expect(localize(content, "name", "en", "pt-BR")).toEqual({
      value: "Praia",
      locale: "pt-BR",
      fallback: true,
      machineTranslated: false,
    });
  });
});
