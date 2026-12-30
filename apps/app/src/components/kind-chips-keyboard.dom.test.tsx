// @vitest-environment happy-dom
import { createElement } from "react";
import type { ScrollViewProps } from "react-native";
import { expect, it, vi } from "vitest";

import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { LocaleProvider } from "@/i18n/provider";

const seen = vi.hoisted(() => ({ taps: [] as unknown[] }));
vi.mock("react-native", async () => {
  const actual =
    await vi.importActual<typeof import("react-native")>("react-native");
  return {
    ...actual,
    ScrollView: (props: ScrollViewProps) => {
      seen.taps.push(props.keyboardShouldPersistTaps);
      return createElement(actual.ScrollView, props);
    },
  };
});

vi.mock("expo-image", async () => {
  const react = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => react.createElement("img", { alt }),
  };
});
vi.mock("expo-router", () => ({ Link: () => null }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const { KindChips } = await import("./places-top");

// With the phone keyboard open for the search field, a row that keeps the
// default swallows the first tap to close the keyboard.
it("lets the first tap on a kind through while the keyboard is open", () => {
  const handle = renderWithTheme(
    <LocaleProvider locale="en">
      <KindChips
        categories={loadFixture("cotijuba", "categories")}
        places={loadFixture("cotijuba", "places")}
        kind={null}
        onPick={() => {}}
      />
    </LocaleProvider>,
  );
  try {
    expect(seen.taps).toContain("handled");
  } finally {
    handle.unmount();
  }
});
