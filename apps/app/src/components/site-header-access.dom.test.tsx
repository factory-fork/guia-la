// @vitest-environment happy-dom
import { act, createElement, type ReactElement, type ReactNode } from "react";
import type { ViewProps } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

/**
 * Failure class served: a header that works by touch only, where a keyboard
 * loses its place, VoiceOver can't leave the menu, or large text pushes the
 * controls off the screen.
 */
const env = vi.hoisted(() => ({
  platform: "web" as "web" | "ios",
  escape: undefined as undefined | (() => void),
}));

vi.mock("react-native", async () => {
  const actual =
    await vi.importActual<typeof import("react-native")>("react-native");
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return env.platform;
      },
    },
    useWindowDimensions: () => ({
      width: 768,
      height: 1024,
      scale: 1,
      fontScale: 1,
    }),
    // The web build of View drops this handler, so it is kept here.
    View: (props: ViewProps) => {
      if (props.onAccessibilityEscape) env.escape = props.onAccessibilityEscape;
      return createElement(actual.View, props);
    },
    Modal: ({
      visible,
      children,
    }: {
      visible?: boolean;
      children?: ReactNode;
    }) => (visible ? children : null),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-image", async () => {
  const react = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => react.createElement("img", { alt }),
  };
});
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    usePathname: () => "/en/places",
    useGlobalSearchParams: () => ({}),
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      react.cloneElement(children as ReactElement<{ href?: string }>, { href }),
  };
});
vi.mock("@/config/runtime", () => ({
  getAppConfig: () => ({ destinationId: "cotijuba" }),
}));
vi.mock("@/lib/visible-widgets", () => ({
  useVisibleWidgets: () => ({
    "local-services": {},
    places: {},
    tides: {},
    transport: {},
  }),
}));
vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));

const { SiteHeader } = await import("./site-header");

let handle: ReturnType<typeof renderWithTheme>;
const byId = (id: string) =>
  handle.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const open = async () => {
  handle = renderWithTheme(<SiteHeader />);
  await act(async () => {});
  await act(async () => byId("language-link")!.click());
  expect(byId("language-menu")).not.toBeNull();
};

beforeEach(() => {
  env.platform = "web";
  env.escape = undefined;
});
afterEach(() => handle.unmount());

describe("header access", () => {
  it("gives the keyboard its place back after a language is chosen", async () => {
    await open();
    const current = byId("language-option-en")!;
    current.focus();
    await act(async () => current.click());
    expect(byId("language-menu")).toBeNull();
    expect(document.activeElement).toBe(byId("language-link"));
  });

  it("lets VoiceOver leave the menu with its escape gesture", async () => {
    env.platform = "ios";
    await open();
    expect(env.escape).toBeDefined();
    await act(async () => env.escape!());
    expect(byId("language-menu")).toBeNull();
  });

  it("wraps the wide navigation when the text is too large for one row", async () => {
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    expect(getComputedStyle(byId("top-nav")!).flexWrap).toBe("wrap");
  });

  it("keeps one long link inside the navigation, its label cut short", async () => {
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    const link = byId("bar-places")!;
    expect(getComputedStyle(link).maxWidth).toBe("100%");
    expect(getComputedStyle(link.lastElementChild!).flexShrink).toBe("1");
  });
});
