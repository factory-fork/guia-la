// @vitest-environment happy-dom
import { createContext, useContext } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

/**
 * Failure class served: an empty strip between a page and the bottom bar on a
 * phone with a home indicator, or a page without the bar running under it.
 */

const harness = vi.hoisted(() => ({ pathname: "/en" }));
vi.mock("expo-router", () => ({ usePathname: () => harness.pathname }));
vi.mock("react-native-safe-area-context", () => {
  const SafeAreaInsetsContext = createContext({
    top: 47,
    bottom: 34,
    left: 0,
    right: 0,
  });
  return {
    SafeAreaInsetsContext,
    useSafeAreaInsets: () => useContext(SafeAreaInsetsContext),
  };
});

const { PageArea } = await import("./page-area");
const { Screen } = await import("./screen");

let handle: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => handle?.unmount());

const padding = (pathname: string) => {
  harness.pathname = pathname;
  handle = renderWithTheme(
    <PageArea>
      <Screen testID="page" />
    </PageArea>,
  );
  const page = handle.container.querySelector<HTMLElement>(
    '[data-testid="page"]',
  )!;
  const { paddingTop, paddingBottom } = getComputedStyle(page);
  return [paddingTop, paddingBottom];
};

describe("the room above the bottom bar", () => {
  it("leaves the home indicator to the bar", () => {
    expect(padding("/en/places")).toEqual(["47px", "0px"]);
  });

  it("keeps the room itself where there is no bar", () => {
    expect(padding("/")).toEqual(["47px", "34px"]);
  });
});
