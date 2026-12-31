// @vitest-environment happy-dom
import { act, createElement, type ReactElement, type ReactNode } from "react";
import type { LayoutChangeEvent, ModalProps, ViewProps } from "react-native";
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
  layout: undefined as undefined | ((event: LayoutChangeEvent) => void),
  headerLayout: undefined as undefined | ((event: LayoutChangeEvent) => void),
  modal: undefined as
    | undefined
    | Pick<ModalProps, "statusBarTranslucent" | "navigationBarTranslucent">,
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
  window: { width: 768, height: 1024 },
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
      ...env.window,
      scale: 1,
      fontScale: 1,
    }),
    // The web build of View drops these handlers, so they are kept here.
    View: (props: ViewProps) => {
      if (props.onAccessibilityEscape) env.escape = props.onAccessibilityEscape;
      if (props.onLayout) {
        // The header reports its own height; the Modal's content view reports
        // the window the menu is capped to.
        if (props.testID === "site-header") env.headerLayout = props.onLayout;
        else env.layout = props.onLayout;
      }
      return createElement(actual.View, props);
    },
    Modal: (props: ModalProps) => {
      env.modal = {
        statusBarTranslucent: props.statusBarTranslucent,
        navigationBarTranslucent: props.navigationBarTranslucent,
      };
      return props.visible ? props.children : null;
    },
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
/** A button whose bottom edge is at `bottom` in the window. */
const stubButtonBounds = (element: HTMLElement, bottom = 200) =>
  stubBounds(element, { top: bottom - 50, height: 50 });
/** A node's place in the window, as the browser would report it. */
const stubBounds = (
  element: HTMLElement,
  { top, height }: { top: number; height: number },
) => {
  element.getBoundingClientRect = () =>
    ({
      top,
      y: top,
      bottom: top + height,
      height,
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
  env.layout = undefined;
  env.headerLayout = undefined;
  env.modal = undefined;
  env.insets = { top: 0, bottom: 0, left: 0, right: 0 };
  env.window = { width: 768, height: 1024 };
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

  it("gives the native Modal the edge-to-edge window and follows its later layout", async () => {
    env.platform = "ios";
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    // Expo SDK 58 makes Android edge-to-edge, so the Modal shares the app
    // window's origin: the button's coordinates need no mapping.
    expect(env.modal?.statusBarTranslucent).toBe(true);
    expect(env.modal?.navigationBarTranslucent).toBe(true);
    expect(byId("language-menu")!.style.top).toBe("204px");
    expect(byId("language-menu")!.style.maxHeight).toBe("816px");
    // The Android Dialog can lay out after the app window; onLayout reports it.
    await act(async () =>
      env.layout!({
        nativeEvent: { layout: { x: 0, y: 0, width: 768, height: 500 } },
      } as LayoutChangeEvent),
    );
    const menu = byId("language-menu")!;
    expect(menu.style.top).toBe("204px");
    // 500 (Modal height) - 204 (menu top) - 4 (smallest bottom inset).
    expect(menu.style.maxHeight).toBe("292px");
  });

  it("keeps the one-row estimate when the button has no layout to measure", async () => {
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    await act(async () => byId("language-link")!.click());
    const before = byId("language-menu")!.style.maxHeight;
    await flushMeasurement();
    expect(byId("language-menu")!.style.maxHeight).toBe(before);
  });

  it("moves the web menu up by the amount the clamp took from the gap", async () => {
    env.window = { width: 768, height: 200 };
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!, 180);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    const menu = byId("language-menu")!;
    // The menu starts at 146, 34 px above the button's 180 px bottom; the
    // margin gives those 34 px back.
    expect(menu.style.marginTop).toBe("-34px");
    // 200 (window) - 146 (menu top) - 4 (smallest bottom inset).
    expect(menu.style.maxHeight).toBe("50px");
  });

  it("measures the button again when the window changes size while the menu is open", async () => {
    env.platform = "ios";
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    // The window got shorter and the header wrapped onto more rows.
    env.window = { width: 768, height: 800 };
    stubButtonBounds(byId("language-link")!, 260);
    handle.rerender(<SiteHeader />);
    await flushMeasurement();
    const menu = byId("language-menu")!;
    expect(menu.style.top).toBe("264px");
    expect(menu.style.maxHeight).toBe("532px");
  });

  it("measures the button again when the header lays out again at the same window size", async () => {
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    expect(byId("language-menu")!.style.maxHeight).toBe("816px");
    expect(env.headerLayout).toBeDefined();
    // The offline badge appeared or the navigation wrapped: the header grew,
    // but the window kept its size.
    stubButtonBounds(byId("language-link")!, 300);
    await act(async () =>
      env.headerLayout!({
        nativeEvent: { layout: { x: 0, y: 0, width: 768, height: 140 } },
      } as LayoutChangeEvent),
    );
    await flushMeasurement();
    // 1024 (window) - 300 (button bottom) - 4 (gap) - 4 (smallest bottom inset).
    expect(byId("language-menu")!.style.maxHeight).toBe("716px");
  });

  it("keeps one option on screen when the button sits near the window's bottom", async () => {
    env.platform = "ios";
    env.window = { width: 768, height: 200 };
    handle = renderWithTheme(<SiteHeader />);
    await act(async () => {});
    stubButtonBounds(byId("language-link")!, 180);
    await act(async () => byId("language-link")!.click());
    await flushMeasurement();
    const menu = byId("language-menu")!;
    // 200 (window) - 4 (smallest bottom inset) - 44 (one option) - 2 (the
    // menu's two borders) - 4 (the list's top padding).
    expect(menu.style.top).toBe("146px");
    expect(menu.style.maxHeight).toBe("50px");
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
