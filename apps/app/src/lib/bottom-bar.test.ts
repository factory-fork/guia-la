import { describe, expect, it, vi } from "vitest";

import { activeItem, barLocale } from "./bottom-bar";

vi.mock("@/components/icon", () => ({}));

describe("the bottom bar's place in the guide", () => {
  it.each([
    ["/", null],
    ["/en", "en"],
    ["/pt-BR/places/praia", "pt-BR"],
    ["/storybook", null],
    ["/+not-found", null],
  ])("%s is in language %s", (path, locale) =>
    expect(barLocale(path)).toBe(locale),
  );

  it.each([
    ["/en", "today"],
    ["/en/", "today"],
    ["/en/widgets/tides", "today"],
    ["/en/weather", "today"],
    ["/pt-BR/weather", "today"],
    ["/en/places", "places"],
    ["/en/places/praia-da-ponta-norte", "places"],
    ["/en/widgets/places", "places"],
    ["/en/widgets/transport", "boats"],
    ["/en/widgets/local-services", "mototaxi"],
    ["/en/privacy", null],
    ["/en/placesx", null],
  ])("%s belongs to %s", (path, item) => expect(activeItem(path)).toBe(item));
});
