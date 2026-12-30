import { describe, expect, it } from "vitest";

import { serializeQueryParams, switchLocalePath } from "./locale-path";

describe("serializeQueryParams", () => {
  it("preserves active filter params and omits locale", () => {
    const search = serializeQueryParams("/en/places", {
      locale: "en",
      kind: "beach",
      saved: "1",
    });
    expect(search).toBe("?kind=beach&saved=1");
    expect(switchLocalePath("/en/places", search, "pt-BR")).toBe(
      "/pt-BR/places?kind=beach&saved=1",
    );
  });

  it("omits dynamic slug segment already present in pathname", () => {
    const search = serializeQueryParams("/en/places/praia-da-ponta-norte", {
      locale: "en",
      slug: "praia-da-ponta-norte",
    });
    expect(search).toBe("");
    expect(
      switchLocalePath("/en/places/praia-da-ponta-norte", search, "fr"),
    ).toBe("/fr/places/praia-da-ponta-norte");
  });

  it("keeps non-route params alongside slug and supports array values", () => {
    const search = serializeQueryParams("/en/widgets/places", {
      locale: "en",
      place: "pousada-casa-do-cais",
      tag: ["a", "b"],
      empty: "",
      missing: undefined,
      __expoInternal: "1",
    });
    expect(search).toBe("?place=pousada-casa-do-cais&tag=a&tag=b");
  });

  it("returns empty string when only route params exist", () => {
    expect(serializeQueryParams("/en", { locale: "en" })).toBe("");
  });
});
