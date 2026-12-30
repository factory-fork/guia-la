// @vitest-environment happy-dom
import type { MapViewProps } from "@guia-la/map";
import { renderWithTheme } from "@guia-la/testing/render";
import { act, createElement } from "react";
import type { ScrollViewProps } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlacesMap } from "./map";

/**
 * Failure class served: a search field in the header with the phone keyboard
 * open, where the first tap on a button only closes the keyboard.
 */
const seen = vi.hoisted(() => ({
  map: undefined as unknown,
  taps: {} as Record<string, unknown>,
}));
vi.mock("@guia-la/map/src/map", () => ({
  MapView: (props: unknown) => {
    seen.map = props;
    return null;
  },
}));
vi.mock("react-native", async () => {
  const actual =
    await vi.importActual<typeof import("react-native")>("react-native");
  return {
    ...actual,
    ScrollView: (props: ScrollViewProps) => {
      seen.taps[props.testID ?? ""] = props.keyboardShouldPersistTaps;
      return createElement(actual.ScrollView, props);
    },
  };
});

let screen: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  screen?.unmount();
  screen = undefined;
});

describe("PlacesMap with the keyboard open", () => {
  it("lets the first tap through on the map and on its list", async () => {
    screen = renderWithTheme(
      <PlacesMap
        center={{ lat: -1.25, lng: -48.55 }}
        zoom={12}
        bounds={{ west: -48.6, south: -1.3, east: -48.5, north: -1.2 }}
        places={[]}
        t={(key) => key}
        onOpenPlace={() => {}}
      />,
    );
    for (let i = 0; i < 50 && !seen.map; i += 1) {
      await act(() => new Promise((done) => setImmediate(done)));
    }
    expect(seen.taps["places-map"]).toBe("handled");
    act(() => (seen.map as MapViewProps).onMapUnavailable?.());
    expect(seen.taps["places-map-list"]).toBe("handled");
  });
});
