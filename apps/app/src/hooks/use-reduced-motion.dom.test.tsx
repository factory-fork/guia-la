// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot: (container: HTMLElement) => {
    render: (node: ReactNode) => void;
    unmount: () => void;
  };
};

const harness = vi.hoisted(() => ({
  os: "ios" as "ios" | "android" | "web",
  isReduceMotionEnabled: vi.fn<() => Promise<boolean>>(),
  addEventListener: vi.fn(),
  listeners: new Set<(enabled: boolean) => void>(),
  removeSpies: [] as ReturnType<typeof vi.fn>[],
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return harness.os;
    },
  },
  AccessibilityInfo: {
    isReduceMotionEnabled: () => harness.isReduceMotionEnabled(),
    addEventListener: (event: string, listener: (enabled: boolean) => void) => {
      harness.addEventListener(event, listener);
      harness.listeners.add(listener);
      const remove = vi.fn(() => {
        harness.listeners.delete(listener);
      });
      harness.removeSpies.push(remove);
      return { remove };
    },
  },
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function emitNative(enabled: boolean) {
  for (const listener of [...harness.listeners]) {
    listener(enabled);
  }
}

async function mountHook() {
  const { useReducedMotion } = await import("./use-reduced-motion");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let value = false;
  function Probe() {
    value = useReducedMotion();
    return <span data-testid="value">{String(value)}</span>;
  }
  act(() => {
    root.render(<Probe />);
  });
  return {
    get value() {
      return value;
    },
    text: () => container.textContent,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  vi.resetModules();
  harness.os = "ios";
  harness.isReduceMotionEnabled = vi.fn(() => Promise.resolve(false));
  harness.addEventListener = vi.fn();
  harness.listeners.clear();
  harness.removeSpies = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useReducedMotion (native)", () => {
  it("reads the initial AccessibilityInfo preference and updates on reduceMotionChanged", async () => {
    const initial = deferred<boolean>();
    harness.isReduceMotionEnabled.mockReturnValueOnce(initial.promise);

    const view = await mountHook();
    expect(view.value).toBe(false);
    expect(harness.addEventListener).toHaveBeenCalledWith(
      "reduceMotionChanged",
      expect.any(Function),
    );

    await act(async () => {
      initial.resolve(true);
      await initial.promise;
    });
    expect(view.value).toBe(true);

    act(() => {
      emitNative(false);
    });
    expect(view.value).toBe(false);

    act(() => {
      emitNative(true);
    });
    expect(view.value).toBe(true);

    view.unmount();
    expect(harness.removeSpies).toHaveLength(1);
    expect(harness.removeSpies[0]).toHaveBeenCalledTimes(1);
  });

  it("shares one subscription across consumers and cleans up when the last unmounts", async () => {
    harness.isReduceMotionEnabled.mockResolvedValueOnce(false);
    const first = await mountHook();
    const second = await mountHook();

    expect(harness.addEventListener).toHaveBeenCalledTimes(1);
    expect(harness.removeSpies).toHaveLength(1);

    act(() => {
      emitNative(true);
    });
    expect(first.value).toBe(true);
    expect(second.value).toBe(true);

    first.unmount();
    expect(harness.removeSpies[0]).not.toHaveBeenCalled();

    second.unmount();
    expect(harness.removeSpies[0]).toHaveBeenCalledTimes(1);

    harness.isReduceMotionEnabled.mockResolvedValueOnce(false);
    const third = await mountHook();
    expect(harness.addEventListener).toHaveBeenCalledTimes(2);
    third.unmount();
    expect(harness.removeSpies[1]).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale initial query that resolves after a newer reduceMotionChanged event", async () => {
    const initial = deferred<boolean>();
    harness.isReduceMotionEnabled.mockReturnValueOnce(initial.promise);

    const view = await mountHook();
    act(() => {
      emitNative(true);
    });
    expect(view.value).toBe(true);

    await act(async () => {
      initial.resolve(false);
      await initial.promise;
    });
    expect(view.value).toBe(true);
    view.unmount();
  });

  it("ignores a pending query from a previous subscription after unmount and remount", async () => {
    const stale = deferred<boolean>();
    const fresh = deferred<boolean>();
    harness.isReduceMotionEnabled
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise);

    const first = await mountHook();
    first.unmount();

    const second = await mountHook();
    await act(async () => {
      fresh.resolve(false);
      await fresh.promise;
    });
    expect(second.value).toBe(false);

    await act(async () => {
      stale.resolve(true);
      await stale.promise;
    });
    expect(second.value).toBe(false);
    second.unmount();
  });
});

describe("useReducedMotion (web legacy listener fallback)", () => {
  it("subscribes via addListener/removeListener when addEventListener is unavailable", async () => {
    harness.os = "web";
    const listeners: ((event: MediaQueryListEvent) => void)[] = [];
    const removeListener = vi.fn((cb: (event: MediaQueryListEvent) => void) => {
      const idx = listeners.indexOf(cb);
      if (idx >= 0) listeners.splice(idx, 1);
    });
    const addListener = vi.fn((cb: (event: MediaQueryListEvent) => void) => {
      listeners.push(cb);
    });
    let matches = false;

    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener,
      removeListener,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    try {
      const view = await mountHook();
      expect(view.value).toBe(false);
      expect(addListener).toHaveBeenCalledTimes(1);

      act(() => {
        matches = true;
        for (const cb of [...listeners]) {
          cb({ matches: true } as MediaQueryListEvent);
        }
      });
      expect(view.value).toBe(true);

      view.unmount();
      expect(removeListener).toHaveBeenCalledTimes(1);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
