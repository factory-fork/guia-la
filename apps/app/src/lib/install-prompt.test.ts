import { describe, expect, it } from "vitest";

import {
  MIN_ENGAGED_PAGES,
  installDismissedKey,
  isInstallDismissed,
  isIosSafari,
  isStandalone,
  markInstallDismissed,
  recordPageVisit,
  resolveInstallMode,
  type StorageLike,
} from "./install-prompt";

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function throwingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
}

describe("isStandalone", () => {
  it("detects display-mode standalone", () => {
    expect(
      isStandalone({
        matchMedia: (query) => ({
          matches: query === "(display-mode: standalone)",
        }),
        navigator: {},
      }),
    ).toBe(true);
  });

  it("detects iOS navigator.standalone", () => {
    expect(
      isStandalone({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: true },
      }),
    ).toBe(true);
  });

  it("returns false in a regular browser tab", () => {
    expect(
      isStandalone({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: false },
      }),
    ).toBe(false);
  });
});

describe("isIosSafari", () => {
  const IPHONE_SAFARI =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
  const IPHONE_CHROME =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
  const IPHONE_FIREFOX =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15";
  const IPHONE_EDGE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/131.0 Mobile/15E148 Safari/605.1.15";
  const IPADOS_SAFARI =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
  const ANDROID_CHROME =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

  it("matches iPhone Safari and touch-capable iPadOS Safari", () => {
    expect(isIosSafari(IPHONE_SAFARI, 5)).toBe(true);
    expect(isIosSafari(IPADOS_SAFARI, 5)).toBe(true);
  });

  it("excludes other iOS browsers, desktop macOS, and Android Chrome", () => {
    expect(isIosSafari(IPHONE_CHROME, 5)).toBe(false);
    expect(isIosSafari(IPHONE_FIREFOX, 5)).toBe(false);
    expect(isIosSafari(IPHONE_EDGE, 5)).toBe(false);
    expect(isIosSafari(IPADOS_SAFARI, 0)).toBe(false);
    expect(isIosSafari(ANDROID_CHROME, 5)).toBe(false);
  });
});

describe("install prompt persistence and engagement", () => {
  it("tracks distinct normalized paths per destination", () => {
    const storage = memoryStorage();
    expect(recordPageVisit("cotijuba", "/pt-BR/", storage)).toBe(1);
    expect(recordPageVisit("cotijuba", "/pt-BR?kind=beach", storage)).toBe(1);
    expect(recordPageVisit("cotijuba", "/pt-BR/places", storage)).toBe(2);
    expect(recordPageVisit("serra", "/pt-BR", storage)).toBe(1);
  });

  it("persists dismissal permanently per destination", () => {
    const storage = memoryStorage();
    expect(installDismissedKey("cotijuba")).toBe(
      "guia-la:install-dismissed:cotijuba",
    );
    expect(isInstallDismissed("cotijuba", storage)).toBe(false);
    markInstallDismissed("cotijuba", storage);
    expect(isInstallDismissed("cotijuba", storage)).toBe(true);
    expect(isInstallDismissed("serra", storage)).toBe(false);
  });

  it("survives unavailable storage without throwing", () => {
    const storage = throwingStorage();
    expect(isInstallDismissed("cotijuba", storage)).toBe(false);
    expect(() => markInstallDismissed("cotijuba", storage)).not.toThrow();
    expect(recordPageVisit("cotijuba", "/en", storage)).toBe(1);
    expect(recordPageVisit("cotijuba", "/en/places", storage)).toBe(2);
  });

  it("honors in-memory dismissal and visits when reads succeed but writes throw", () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(isInstallDismissed("cotijuba", storage)).toBe(false);
    expect(() => markInstallDismissed("cotijuba", storage)).not.toThrow();
    expect(isInstallDismissed("cotijuba", storage)).toBe(true);
    expect(isInstallDismissed("serra", storage)).toBe(false);

    expect(recordPageVisit("cotijuba", "/pt-BR", storage)).toBe(1);
    expect(recordPageVisit("cotijuba", "/pt-BR/places", storage)).toBe(2);
    expect(recordPageVisit("serra", "/pt-BR", storage)).toBe(1);
  });
});

describe("resolveInstallMode", () => {
  const base = {
    platform: "web",
    standalone: false,
    dismissed: false,
    visitedCount: MIN_ENGAGED_PAGES,
    hasDeferredPrompt: false,
    iosSafari: false,
  };

  it("hides on native, standalone, dismissed, or before light engagement", () => {
    expect(
      resolveInstallMode({ ...base, platform: "ios", iosSafari: true }),
    ).toBe("none");
    expect(
      resolveInstallMode({
        ...base,
        standalone: true,
        hasDeferredPrompt: true,
      }),
    ).toBe("none");
    expect(
      resolveInstallMode({ ...base, dismissed: true, hasDeferredPrompt: true }),
    ).toBe("none");
    expect(
      resolveInstallMode({
        ...base,
        visitedCount: MIN_ENGAGED_PAGES - 1,
        hasDeferredPrompt: true,
      }),
    ).toBe("none");
  });

  it("selects native mode when beforeinstallprompt is available, else ios on iOS Safari", () => {
    expect(resolveInstallMode({ ...base, hasDeferredPrompt: true })).toBe(
      "native",
    );
    expect(resolveInstallMode({ ...base, iosSafari: true })).toBe("ios");
    expect(resolveInstallMode({ ...base })).toBe("none");
  });
});
