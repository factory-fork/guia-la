// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_LOCALES } from "@guia-la/core";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const env = vi.hoisted(() => ({
  pathname: "/en",
  destinationId: "cotijuba" as "cotijuba" | "serra",
  widgets: ["local-services", "places", "tides", "transport"],
  online: true,
  onlineListeners: new Set<(online: boolean) => void>(),
  width: 375,
  height: 812,
}));

vi.mock("react-native", async () => {
  const actual =
    await vi.importActual<typeof import("react-native")>("react-native");
  return {
    ...actual,
    useWindowDimensions: () => ({
      width: env.width,
      height: env.height,
      scale: 1,
      fontScale: 1,
    }),
  };
});

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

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
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      react.cloneElement(children as ReactElement<{ href?: string }>, { href }),
  };
});

vi.mock("@/config/runtime", () => ({
  getAppConfig: () => ({ destinationId: env.destinationId }),
}));

vi.mock("@/lib/visible-widgets", () => ({
  useVisibleWidgets: () =>
    Object.fromEntries(env.widgets.map((id) => [id, {}])),
}));

vi.mock("@/lib/net", () => ({
  isOnline: () => env.online,
  subscribeOnline: (listener: (online: boolean) => void) => {
    env.onlineListeners.add(listener);
    return () => {
      env.onlineListeners.delete(listener);
    };
  },
}));

const { SiteHeader } = await import("./site-header");
const { BottomBar } = await import("./bottom-bar");
const { LanguageLink, SharedHeaderContext } = await import("./language-link");

function setOnline(online: boolean) {
  env.online = online;
  for (const listener of env.onlineListeners) listener(online);
}

const byId = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));

let handle: ReturnType<typeof renderWithTheme> | undefined;

async function renderFrame() {
  handle = renderWithTheme(
    <>
      <SiteHeader />
      <SharedHeaderContext.Provider value={true}>
        <LanguageLink locale="en" variant="link" />
      </SharedHeaderContext.Provider>
      <BottomBar />
    </>,
  );
  await act(async () => {});
  return handle.container;
}

beforeEach(() => {
  env.pathname = "/en";
  env.destinationId = "cotijuba";
  env.widgets = ["local-services", "places", "tides", "transport"];
  env.online = true;
  env.onlineListeners.clear();
  env.width = 375;
  env.height = 812;
  window.history.replaceState(null, "", "/en");
});

afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

describe("shared header and responsive navigation", () => {
  it.each(["/", "/storybook", "/+not-found"])(
    "hides SiteHeader and BottomBar on %s",
    async (pathname) => {
      env.pathname = pathname;
      const root = await renderFrame();
      expect(byId(root, "site-header")).toBeNull();
      expect(byId(root, "bottom-bar")).toBeNull();
    },
  );

  it("shows the destination name and deduplicates inner LanguageLink controls", async () => {
    const root = await renderFrame();
    const header = byId(root, "site-header");
    expect(header).not.toBeNull();
    expect(header?.textContent).toContain("Cotijuba");
    expect(root.querySelectorAll('[data-testid="language-link"]')).toHaveLength(
      1,
    );

    handle?.unmount();
    env.destinationId = "serra";
    env.widgets = ["places", "trails"];
    const serra = await renderFrame();
    expect(byId(serra, "site-header")?.textContent).toContain("Serra Vidraça");
  });

  it("shows the offline badge only when offline and updates live", async () => {
    const root = await renderFrame();
    expect(byId(root, "offline-badge")).toBeNull();

    await act(async () => {
      setOnline(false);
    });
    const badge = byId(root, "offline-badge");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain(createT("en")("nav.offline"));

    await act(async () => {
      setOnline(true);
    });
    expect(byId(root, "offline-badge")).toBeNull();
  });

  it("keeps a tablet app's header as wide as before, with no stylesheet", async () => {
    env.width = 800;
    const root = await renderFrame();
    const row = byId(root, "site-header")!.firstElementChild as HTMLElement;
    expect(getComputedStyle(row).maxWidth).toBe("1024px");
  });

  it("never flashes the offline badge in SSR markup", async () => {
    const { ThemeProvider } = await import("@guia-la/ui");
    env.online = false;
    const html = renderToStaticMarkup(
      <ThemeProvider initialPresetId="cotijuba" initialModeSetting="light">
        <SiteHeader />
      </ThemeProvider>,
    );
    expect(html).not.toContain('data-testid="offline-badge"');
  });

  it("renders mobile-first in SSR markup even on wide viewports", async () => {
    const { ThemeProvider } = await import("@guia-la/ui");
    env.width = 1280;
    env.pathname = "/en/places";
    const html = renderToStaticMarkup(
      <ThemeProvider initialPresetId="cotijuba" initialModeSetting="light">
        <SiteHeader />
        <BottomBar />
      </ThemeProvider>,
    );
    expect(html).not.toContain('data-testid="top-nav"');
    expect(html).toContain('data-testid="bottom-bar"');
  });

  it("keeps the bottom bar on narrow phones and moves nav into the header on wide screens", async () => {
    env.pathname = "/en/places/praia-da-ponta-norte";
    env.width = 375;
    const phone = await renderFrame();
    expect(byId(phone, "top-nav")).toBeNull();
    const bottom = byId(phone, "bottom-bar");
    expect(bottom).not.toBeNull();
    expect(phone.querySelectorAll('[role="navigation"]')).toHaveLength(1);
    expect(byId(bottom!, "bar-places")?.getAttribute("aria-current")).toBe(
      "page",
    );

    handle?.unmount();
    env.width = 1280;
    const desktop = await renderFrame();
    expect(byId(desktop, "bottom-bar")).toBeNull();
    const topNav = byId(desktop, "top-nav");
    expect(topNav).not.toBeNull();
    expect(desktop.querySelectorAll('[role="navigation"]')).toHaveLength(1);
    expect(topNav?.getAttribute("aria-label")).toBe(createT("en")("nav.label"));
    expect(hrefs(topNav!)).toEqual([
      "/en",
      "/en/places",
      "/en/widgets/transport",
      "/en/widgets/local-services",
    ]);
    expect(byId(topNav!, "bar-places")?.getAttribute("aria-current")).toBe(
      "page",
    );
    expect(byId(topNav!, "bar-today")?.getAttribute("aria-current")).toBeNull();
  });

  it("filters wide-screen nav links by destination widgets", async () => {
    env.destinationId = "serra";
    env.widgets = ["places", "trails"];
    env.width = 1280;
    const root = await renderFrame();
    const topNav = byId(root, "top-nav")!;
    expect(hrefs(topNav)).toEqual(["/en", "/en/places"]);
    expect(byId(topNav, "bar-boats")).toBeNull();
    expect(byId(topNav, "bar-mototaxi")).toBeNull();
  });

  it("toggles an accessible same-page locale menu preserving path and query string", async () => {
    env.pathname = "/en/places";
    window.history.replaceState(null, "", "/en/places?kind=beach&saved=1");
    const root = await renderFrame();
    const trigger = byId(root, "language-link")!;
    expect(trigger.textContent).toBe("EN");
    expect(trigger.getAttribute("aria-label")).toBe("EN, Language: English");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(byId(root, "language-menu")).toBeNull();

    await act(async () => {
      trigger.click();
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const menu = byId(root, "language-menu")!;
    expect(menu).not.toBeNull();
    expect(hrefs(menu)).toEqual(
      UI_LOCALES.map((locale) => `/${locale}/places?kind=beach&saved=1`),
    );
    const current = menu.querySelectorAll('[aria-current="true"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe(
      "/en/places?kind=beach&saved=1",
    );

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(byId(root, "language-menu")).toBeNull();
  });

  it.each(UI_LOCALES)(
    "%s: renders localized header labels without raw keys",
    async (locale) => {
      env.pathname = `/${locale}/places`;
      env.online = false;
      env.width = 1280;
      const root = await renderFrame();
      const t = createT(locale);
      expect(byId(root, "offline-badge")?.textContent).toContain(
        t("nav.offline"),
      );
      await act(async () => {
        byId(root, "language-link")!.click();
      });
      expect(byId(root, "language-menu")?.getAttribute("aria-label")).toBe(
        t("nav.chooseLanguage"),
      );
      expect(root.innerHTML).not.toMatch(/nav\.[a-z]|\{\{/i);
    },
  );
});
