import { describe, expect, it } from "vitest";

import type { Locale } from "@guia-la/core";

import { switchLocalePath } from "./locale-path";

describe("switchLocalePath", () => {
  it.each([
    [
      "/en/places",
      "?kind=beach&saved=1",
      "pt-BR",
      "/pt-BR/places?kind=beach&saved=1",
    ],
    ["/en", "", "fr", "/fr"],
    ["/en/", "", "de", "/de"],
    [
      "/pt-BR/places/praia-da-ponta-norte",
      "",
      "es",
      "/es/places/praia-da-ponta-norte",
    ],
    [
      "/en/widgets/transport",
      "?tab=week",
      "nl",
      "/nl/widgets/transport?tab=week",
    ],
    ["/en/places", "kind=stay", "pt-BR", "/pt-BR/places?kind=stay"],
    ["/en/places", "?", "fr", "/fr/places"],
    ["/en/places/", "", "de", "/de/places"],
    ["/en//evil.com", "", "fr", "/fr/evil.com"],
    ["/en/places?kind=beach", "", "es", "/es/places?kind=beach"],
    ["/", "", "pt-BR", "/pt-BR"],
    ["/unknown/places", "?kind=beach", "en", "/en"],
    ["", "", "fr", "/fr"],
  ] as const)(
    "maps (%s, %s) to %s -> %s",
    (pathname, search, nextLocale, expected) => {
      expect(switchLocalePath(pathname, search, nextLocale)).toBe(expected);
    },
  );

  it("falls back to / when nextLocale is not a known locale", () => {
    expect(switchLocalePath("/en/places", "?kind=beach", "xx" as Locale)).toBe(
      "/",
    );
  });
});
