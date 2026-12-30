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
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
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
  useSafeAreaInsets: () => env.insets,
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
/** A button whose bottom edge is at 200 in a 1024-tall window. */
const stubButtonBounds = (element: HTMLElement) => {
  element.getBoundingClientRect = () =>
    ({
      top: 150,
      y: 150,
      bottom: 200,
      height: 50,
      left: 0,
      x: 0,
      right: 0,
      width: 0,
      toJSON: () => ({}),
    }) as DOMRect;
};
/** The window measurement runs in a timer, as it does on a device. */
const flushMeasurement = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  env.platform = "web";
  env.escape = undefined;
  env.insets = { top: 0, bottom: 0, left: 0, right: 0 };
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

  it("caps the web menu to the room below a button the wrapped header pushed down", async () => {
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    // 1024 (window) - 200 (button bottom) - 4 (gap) - 4 (smallest bottom inset).
    expect(byId("language-menu")!.style.maxHeight).toBe("816px");
  });

  it("starts the native menu below a button the wrapped header pushed down", async () => {
    env.platform = "ios";
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    const menu = byId("language-menu")!;
    expect(menu.style.top).toBe("204px");
    expect(menu.style.maxHeight).toBe("816px");
  });

  it("keeps the header clear of the side safe areas", async () => {
    env.insets = { top: 0, bottom: 0, left: 40, right: 6 };
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    const header = byId("site-header")!;
    expect(getComputedStyle(header).paddingLeft).toBe("40px");
    // The base spacing stays the least padding on the other side.
    expect(getComputedStyle(header).paddingRight).toBe("16px");
  });
});
