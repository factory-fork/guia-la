// @vitest-environment happy-dom
import { createRequire } from "node:module";
import {
  act,
  createContext,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_LOCALES } from "@guia-la/core";
import { renderWithTheme } from "@guia-la/testing/render";

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const env = vi.hoisted(() => ({
  platform: "web" as "web" | "ios" | "android",
  pathname: "/en/places",
  globalParams: {} as Record<string, string | string[] | undefined>,
  width: 375,
  height: 812,
  modalProps: null as null | {
    visible?: boolean;
    transparent?: boolean;
    onRequestClose?: () => void;
  },
}));

vi.mock("react-native", async () => {
  const actual =
    await vi.importActual<typeof import("react-native")>("react-native");
  const { createElement } = await import("react");
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return env.platform;
      },
    },
    useWindowDimensions: () => ({
      width: env.width,
      height: env.height,
      scale: 1,
      fontScale: 1,
    }),
    Modal: ({
      visible,
      transparent,
      onRequestClose,
      children,
    }: {
      visible?: boolean;
      transparent?: boolean;
      onRequestClose?: () => void;
      children?: ReactNode;
    }) => {
      env.modalProps = { visible, transparent, onRequestClose };
      return visible
        ? createElement("div", { "data-testid": "native-modal" }, children)
        : null;
    },
  };
});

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

vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});

vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    usePathname: () => env.pathname,
    useGlobalSearchParams: () => env.globalParams,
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
const { LanguageLink, SharedHeaderContext } = await import("./language-link");
const { PageArea } = await import("./page-area");
const { Screen } = await import("./screen");

const byId = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));

let handle: ReturnType<typeof renderWithTheme> | undefined;

beforeEach(() => {
  env.platform = "web";
  env.pathname = "/en/places";
  env.globalParams = {};
  env.width = 375;
  env.height = 812;
  env.modalProps = null;
});

afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

describe("PR #262 review fixes", () => {
  it("renders a real anchor linking to / before hydration / without JS", async () => {
    const { ThemeProvider } = await import("@guia-la/ui");
    const html = renderToStaticMarkup(
      <ThemeProvider initialPresetId="cotijuba" initialModeSetting="light">
        <SiteHeader />
      </ThemeProvider>,
    );
    expect(html).toMatch(
      /<a[^>]*href="\/"[^>]*data-testid="language-link"|<a[^>]*data-testid="language-link"[^>]*href="\/"/,
    );
  });

  it.each(["android", "ios"] as const)(
    "renders native language menu inside a transparent Modal with backdrop and back-button close (%s)",
    async (os) => {
      env.platform = os;
      env.pathname = "/en/places";
      env.globalParams = { locale: "en", kind: "beach", saved: "1" };

      handle = renderWithTheme(<LanguageLink locale="en" variant="menu" />);
      await act(async () => {});

      await act(async () => {
        byId(handle!.container, "language-link")!.click();
      });

      const modal = byId(handle.container, "native-modal");
      expect(modal).not.toBeNull();
      expect(env.modalProps?.transparent).toBe(true);
      expect(env.modalProps?.visible).toBe(true);

      const menu = byId(modal!, "language-menu");
      expect(menu).not.toBeNull();
      expect(hrefs(menu!)).toEqual(
        UI_LOCALES.map((locale) => `/${locale}/places?kind=beach&saved=1`),
      );

      // Dismiss via backdrop press.
      await act(async () => {
        byId(modal!, "language-menu-backdrop")!.click();
      });
      expect(byId(handle.container, "native-modal")).toBeNull();

      // Reopen and dismiss via Android back / Modal onRequestClose.
      await act(async () => {
        byId(handle!.container, "language-link")!.click();
      });
      expect(byId(handle.container, "native-modal")).not.toBeNull();
      await act(async () => {
        env.modalProps?.onRequestClose?.();
      });
      expect(byId(handle.container, "native-modal")).toBeNull();
    },
  );

  it.each(["web", "android"] as const)(
    "keeps the open menu inside a short window (%s)",
    async (os) => {
      env.platform = os;
      env.height = 280;
      handle = renderWithTheme(<LanguageLink locale="en" variant="menu" />);
      await act(async () => {});
      await act(async () => {
        byId(handle!.container, "language-link")!.click();
      });
      const menu = byId(handle.container, "language-menu")!;
      const maxHeight = parseFloat(getComputedStyle(menu).maxHeight);
      expect(maxHeight).toBeGreaterThan(0);
      // Room for the status bar (47), the header's button (44) and the
      // gesture bar (34).
      expect(maxHeight).toBeLessThanOrEqual(280 - 47 - 44 - 34);
    },
  );

  it("omits dynamic route slug when building native locale switch links", async () => {
    env.platform = "android";
    env.pathname = "/en/places/praia-da-ponta-norte";
    env.globalParams = { locale: "en", slug: "praia-da-ponta-norte" };

    handle = renderWithTheme(<LanguageLink locale="en" variant="menu" />);
    await act(async () => {});
    await act(async () => {
      byId(handle!.container, "language-link")!.click();
    });

    const menu = byId(handle.container, "language-menu")!;
    expect(hrefs(menu)).toEqual(
      UI_LOCALES.map((locale) => `/${locale}/places/praia-da-ponta-norte`),
    );
  });

  it("avoids double top safe-area gap on notched phones and preserves bottom inset on wide tablets", async () => {
    const readPadding = async (pathname: string, width: number) => {
      env.pathname = pathname;
      env.width = width;
      handle?.unmount();
      handle = renderWithTheme(
        <SharedHeaderContext.Provider value={true}>
          <PageArea>
            <Screen testID="page" />
          </PageArea>
        </SharedHeaderContext.Provider>,
      );
      await act(async () => {});
      const style = getComputedStyle(byId(handle.container, "page")!);
      return [style.paddingTop, style.paddingBottom];
    };

    // Narrow localized phone: SiteHeader owns top, BottomBar owns bottom.
    expect(await readPadding("/en/places", 375)).toEqual(["0px", "0px"]);
    // Wide localized tablet: SiteHeader owns top, Screen keeps bottom gesture inset.
    expect(await readPadding("/en/places", 1280)).toEqual(["0px", "34px"]);
    // Non-localized route: Screen keeps both insets.
    expect(await readPadding("/", 375)).toEqual(["47px", "34px"]);
    expect(await readPadding("/", 1280)).toEqual(["47px", "34px"]);
  });
});
