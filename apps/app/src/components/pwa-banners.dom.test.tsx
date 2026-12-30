// @vitest-environment happy-dom
import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const env = vi.hoisted(() => ({
  platform: "web" as "web" | "ios" | "android",
  pathname: "/pt-BR",
  destinationId: "cotijuba" as "cotijuba" | "serra",
  updateWaiting: null as { postMessage: ReturnType<typeof vi.fn> } | null,
  updateListeners: new Set<
    (waiting: { postMessage: ReturnType<typeof vi.fn> } | null) => void
  >(),
  applyOfflineUpdate: vi.fn(() => true),
  dismissOfflineUpdate: vi.fn(),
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
  };
});

vi.mock("expo-router", () => ({
  usePathname: () => env.pathname,
}));

vi.mock("@/config/runtime", () => ({
  getAppConfig: () => ({
    appEnv: "development",
    appVariant: `${env.destinationId}-web`,
    destinationId: env.destinationId,
  }),
}));

vi.mock("@/lib/offline-worker", () => ({
  subscribeOfflineUpdate: (
    listener: (
      waiting: { postMessage: ReturnType<typeof vi.fn> } | null,
    ) => void,
  ) => {
    env.updateListeners.add(listener);
    listener(env.updateWaiting);
    return () => {
      env.updateListeners.delete(listener);
    };
  },
  applyOfflineUpdate: env.applyOfflineUpdate,
  dismissOfflineUpdate: env.dismissOfflineUpdate,
}));

let handle: ReturnType<typeof renderWithTheme> | undefined;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  env.platform = "web";
  env.pathname = "/pt-BR";
  env.destinationId = "cotijuba";
  env.updateWaiting = null;
  env.updateListeners.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  Object.defineProperty(navigator, "standalone", {
    configurable: true,
    value: false,
  });
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  Object.defineProperty(navigator, "maxTouchPoints", {
    configurable: true,
    value: 5,
  });
});

afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed") {
  const prompt = vi.fn(async () => undefined);
  const event = Object.assign(
    new Event("beforeinstallprompt", { cancelable: true }),
    {
      prompt,
      userChoice: Promise.resolve({ outcome, platform: "web" }),
    },
  );
  window.dispatchEvent(event);
  return { event, prompt };
}

describe("InstallBanner", () => {
  it("stays hidden on native platforms", async () => {
    env.platform = "ios";
    const { InstallBanner } = await import("./install-banner");
    handle = renderWithTheme(<InstallBanner />);
    expect(
      handle.container.querySelector('[data-testid="install-banner"]'),
    ).toBeNull();
  });

  it("offers 1-tap install on Chromium after engagement and stays dismissed when refused", async () => {
    const { InstallBanner } = await import("./install-banner");
    const { event, prompt } = fireBeforeInstallPrompt("dismissed");
    expect(event.defaultPrevented).toBe(true);

    // First page visit: below threshold.
    handle = renderWithTheme(<InstallBanner />);
    expect(
      handle.container.querySelector('[data-testid="install-banner"]'),
    ).toBeNull();
    handle.unmount();

    // Second distinct page visit: banner appears.
    env.pathname = "/pt-BR/places";
    handle = renderWithTheme(<InstallBanner />);
    const banner = handle.container.querySelector(
      '[data-testid="install-banner"]',
    );
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("role")).toBe("status");

    const addButton = handle.container.querySelector<HTMLElement>(
      '[data-testid="install-banner-action"]',
    );
    expect(addButton).not.toBeNull();
    addButton!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("guia-la:install-dismissed:cotijuba")).toBe(
      "1",
    );
    expect(
      handle.container.querySelector('[data-testid="install-banner"]'),
    ).toBeNull();
  });

  it("shows iOS Safari step-by-step instructions after engagement and persists dismissal", async () => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    });
    const { InstallBanner } = await import("./install-banner");
    env.pathname = "/en";
    handle = renderWithTheme(<InstallBanner />);
    expect(
      handle.container.querySelector('[data-testid="install-banner"]'),
    ).toBeNull();
    handle.unmount();

    env.pathname = "/en/places";
    handle = renderWithTheme(<InstallBanner />);
    const banner = handle.container.querySelector(
      '[data-testid="install-banner"]',
    );
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("Safari");
    expect(
      handle.container.querySelector('[data-testid="install-banner-action"]'),
    ).toBeNull();

    handle.container
      .querySelector<HTMLElement>('[data-testid="install-banner-dismiss"]')!
      .click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(localStorage.getItem("guia-la:install-dismissed:cotijuba")).toBe(
      "1",
    );
    expect(
      handle.container.querySelector('[data-testid="install-banner"]'),
    ).toBeNull();
  });

  it("renders nothing during SSR without recording a page visit (hydration safe)", async () => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    });
    localStorage.setItem(
      "guia-la:install-pages:cotijuba",
      JSON.stringify(["/en", "/en/places"]),
    );
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const { InstallBanner } = await import("./install-banner");
    env.pathname = "/en/places";

    expect(renderToStaticMarkup(<InstallBanner />)).toBe("");
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });
});

describe("UpdateBanner", () => {
  it("renders nothing when no update is waiting and shows polite status actions when ready", async () => {
    const { UpdateBanner } = await import("./update-banner");
    handle = renderWithTheme(<UpdateBanner />);
    expect(
      handle.container.querySelector('[data-testid="update-banner-action"]'),
    ).toBeNull();

    env.updateWaiting = { postMessage: vi.fn() };
    for (const listener of env.updateListeners) listener(env.updateWaiting);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const banner = handle.container.querySelector(
      '[data-testid="update-banner"]',
    );
    expect(banner?.getAttribute("role")).toBe("status");
    const updateButton = handle.container.querySelector<HTMLElement>(
      '[data-testid="update-banner-action"]',
    );
    expect(updateButton).not.toBeNull();
    updateButton!.click();
    expect(env.applyOfflineUpdate).toHaveBeenCalledTimes(1);

    handle.container
      .querySelector<HTMLElement>('[data-testid="update-banner-dismiss"]')!
      .click();
    expect(env.dismissOfflineUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps the mounted empty status region and puts the update notice inside it", async () => {
    const { UpdateBanner } = await import("./update-banner");
    handle = renderWithTheme(<UpdateBanner />);

    const statusRegion = handle.container.querySelector(
      '[data-testid="update-banner"]',
    );
    expect(statusRegion).not.toBeNull();
    expect(statusRegion?.getAttribute("role")).toBe("status");
    expect(statusRegion?.textContent).toBe("");

    env.updateWaiting = { postMessage: vi.fn() };
    for (const listener of env.updateListeners) listener(env.updateWaiting);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const afterUpdate = handle.container.querySelector(
      '[data-testid="update-banner"]',
    );
    expect(afterUpdate).toBe(statusRegion);
    expect(afterUpdate?.isConnected).toBe(true);
    expect(afterUpdate?.getAttribute("role")).toBe("status");
    expect(afterUpdate?.textContent).toContain(
      "Uma nova versão do guia está pronta.",
    );
  });
});
