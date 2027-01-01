// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Failure class served: a visitor reads one page with signal, and later finds
 * the boat times missing because that screen was never opened.
 */
const read = vi.hoisted(() => ({
  hasApi: vi.fn(() => true),
  readBoatSchedules: vi.fn(async () => []),
  readTides: vi.fn(async () => ({})),
  listLocalServices: vi.fn(async (_locale: string) => []),
}));
vi.mock("@/data/api", () => read);

let worker: EventTarget & { controller: object | null };
const postMessage = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  worker = Object.assign(new EventTarget(), {
    register: vi.fn(async () => ({})),
    ready: Promise.resolve({ active: { postMessage } }),
    controller: null as object | null,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    value: worker,
    configurable: true,
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const keep = async (locale: "en" | "pt-BR") => {
  const { keepPagesOffline } = await import("./offline-worker");
  keepPagesOffline(locale);
  await settle();
};
const takeOver = async () => {
  worker.controller = {};
  worker.dispatchEvent(new Event("controllerchange"));
  await settle();
};

it("asks for the boats, tides and services once the worker can keep them", async () => {
  await keep("pt-BR");
  expect(postMessage).toHaveBeenCalledWith({
    type: "save-pages",
    locale: "pt-BR",
  });
  expect(read.readBoatSchedules).not.toHaveBeenCalled();
  await takeOver();
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(1);
  expect(read.readTides).toHaveBeenCalledTimes(1);
  expect(read.listLocalServices).toHaveBeenCalledWith("pt-BR");
});

it("asks for tides that the worker can save, not for the ones already saved", async () => {
  worker.controller = {};
  await keep("en");
  expect(read.readTides).toHaveBeenCalledWith({ saved: false });
});

it("asks again on a later screen when the tides never answer", async () => {
  worker.controller = {};
  const { keepPagesOffline } = await import("./offline-worker");
  vi.useFakeTimers();
  try {
    // The previous worker waits without end for an address it hasn't saved.
    read.readTides.mockReturnValueOnce(new Promise<object>(() => {}));
    keepPagesOffline("en");
    await vi.advanceTimersByTimeAsync(10_000);
    keepPagesOffline("en");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
    // The second time all three answered.
    keepPagesOffline("en");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["boats", read.readBoatSchedules],
  ["services", read.listLocalServices],
])(
  "asks again on a later screen when the %s never answer",
  async (_name, reader) => {
    worker.controller = {};
    const { keepPagesOffline } = await import("./offline-worker");
    vi.useFakeTimers();
    try {
      reader.mockReturnValueOnce(new Promise<never[]>(() => {}));
      keepPagesOffline("en");
      await vi.advanceTimersByTimeAsync(10_000);
      keepPagesOffline("en");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(read.readTides).toHaveBeenCalledTimes(2);
      // The second time all three answered.
      keepPagesOffline("en");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(read.readTides).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("asks once for each language, however many screens are opened", async () => {
  worker.controller = {};
  await keep("en");
  await keep("en");
  expect(read.listLocalServices).toHaveBeenCalledTimes(1);
});

it("asks for nothing in a build without the API, and survives a failure", async () => {
  worker.controller = {};
  read.hasApi.mockReturnValueOnce(false);
  await keep("en");
  expect(read.readTides).not.toHaveBeenCalled();
  read.readTides.mockRejectedValueOnce(new Error("busy"));
  await keep("pt-BR");
  expect(read.listLocalServices).toHaveBeenCalledWith("pt-BR");
});

it("keeps the photos the first page showed before the worker was there", async () => {
  const fetched = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response(),
  );
  vi.stubGlobal("fetch", fetched);
  document.body.innerHTML =
    '<img src="/photos/praia.jpg"><img src="/photos/below.jpg" loading="lazy"><img src="/assets/logo.png">';
  // The browser has not loaded the lazy one yet: nobody has seen it.
  for (const image of document.querySelectorAll("img:not([loading])")) {
    Object.defineProperty(image, "naturalWidth", { value: 1600 });
  }
  await keep("en");
  expect(fetched).not.toHaveBeenCalled();
  await takeOver();
  expect(fetched.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/photos/praia.jpg",
  ]);
  // One that was on its way arrives later, and is kept too, once.
  const below = document.querySelector('[src="/photos/below.jpg"]')!;
  below.dispatchEvent(new Event("load"));
  below.dispatchEvent(new Event("load"));
  expect(fetched.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/photos/praia.jpg",
    "/photos/below.jpg",
  ]);
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("asks again on a later screen when the signal failed the first time", async () => {
  worker.controller = {};
  read.readBoatSchedules.mockRejectedValueOnce(new Error("no signal"));
  await keep("en");
  await keep("en");
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
  await keep("en");
  expect(read.readBoatSchedules).toHaveBeenCalledTimes(2);
});

it("asks again on a later screen when the tide answer was not ok", async () => {
  worker.controller = {};
  read.readTides.mockResolvedValueOnce({ ok: false, status: 0 });
  await keep("en");
  await keep("en");
  expect(read.readTides).toHaveBeenCalledTimes(2);
  await keep("en");
  expect(read.readTides).toHaveBeenCalledTimes(2);
});

it("notifies listeners when a waiting worker already exists under an active controller", async () => {
  const waitingWorker = { postMessage: vi.fn() };
  worker.controller = {};
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => ({
    waiting: waitingWorker,
    installing: null,
    addEventListener: vi.fn(),
  }));

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });
  mod.keepPagesOffline("en");
  await settle();
  expect(seen.at(-1)).toBe(true);
  unsubscribe();
});

it("notifies on updatefound only when an older controller is active", async () => {
  const reg = Object.assign(new EventTarget(), {
    waiting: null as object | null,
    installing: null as
      | (EventTarget & { state: string; postMessage: ReturnType<typeof vi.fn> })
      | null,
  });
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => reg);

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });
  mod.keepPagesOffline("en");
  await settle();

  // First install (no controller yet): must not announce an update.
  const firstInstall = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage: vi.fn(),
  });
  reg.installing = firstInstall;
  reg.dispatchEvent(new Event("updatefound"));
  firstInstall.state = "installed";
  firstInstall.dispatchEvent(new Event("statechange"));
  expect(seen.at(-1)).toBe(false);

  // Subsequent update with an active controller: must announce.
  worker.controller = {};
  const nextWorker = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage: vi.fn(),
  });
  reg.installing = nextWorker;
  reg.dispatchEvent(new Event("updatefound"));
  nextWorker.state = "installed";
  nextWorker.dispatchEvent(new Event("statechange"));
  expect(seen.at(-1)).toBe(true);

  unsubscribe();
});

it("posts apply-update and reloads once on controllerchange, and supports dismiss", async () => {
  const waitingWorker = { postMessage: vi.fn() };
  worker.controller = {};
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => ({
    waiting: waitingWorker,
    installing: null,
    addEventListener: vi.fn(),
  }));

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });
  mod.keepPagesOffline("en");
  await settle();

  const reload = vi.fn();
  expect(mod.applyOfflineUpdate(reload)).toBe(true);
  expect(waitingWorker.postMessage).toHaveBeenCalledWith({
    type: "apply-update",
  });
  worker.dispatchEvent(new Event("controllerchange"));
  worker.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledTimes(1);

  mod.dismissOfflineUpdate();
  expect(seen.at(-1)).toBe(false);
  expect(mod.applyOfflineUpdate(reload)).toBe(false);
  unsubscribe();
});

it("observes a worker that is already installing when tracking starts without double-binding", async () => {
  const installingWorker = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage: vi.fn(),
  });
  const reg = Object.assign(new EventTarget(), {
    waiting: null as object | null,
    installing: installingWorker,
  });
  worker.controller = {};
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => reg);

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });

  mod.keepPagesOffline("en");
  await settle();
  // Calling keepPagesOffline again with the same installing worker must not double-bind.
  mod.keepPagesOffline("pt-BR");
  await settle();

  installingWorker.state = "installed";
  installingWorker.dispatchEvent(new Event("statechange"));
  expect(seen.at(-1)).toBe(true);
  expect(seen.filter(Boolean)).toHaveLength(1);

  unsubscribe();
});

it("clears the update notice when the waiting worker activates, becomes redundant, or another tab takes over", async () => {
  const waitingWorker = Object.assign(new EventTarget(), {
    state: "installed",
    postMessage: vi.fn(),
  });
  worker.controller = {};
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => ({
    waiting: waitingWorker,
    installing: null,
    addEventListener: vi.fn(),
  }));

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });
  mod.keepPagesOffline("en");
  await settle();
  expect(seen.at(-1)).toBe(true);

  waitingWorker.state = "activating";
  waitingWorker.dispatchEvent(new Event("statechange"));
  expect(seen.at(-1)).toBe(false);

  // Another waiting update clears when controllerchange fires (applied in another tab).
  const secondWaiting = Object.assign(new EventTarget(), {
    state: "installed",
    postMessage: vi.fn(),
  });
  const reg2 = Object.assign(new EventTarget(), {
    waiting: secondWaiting,
    installing: null,
  });
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => reg2);
  mod.keepPagesOffline("pt-BR");
  await settle();
  expect(seen.at(-1)).toBe(true);

  worker.dispatchEvent(new Event("controllerchange"));
  expect(seen.at(-1)).toBe(false);

  unsubscribe();
});

it("skips announcing when an installing worker moves straight to activating", async () => {
  const installingWorker = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage: vi.fn(),
  });
  const reg = Object.assign(new EventTarget(), {
    waiting: null as object | null,
    installing: installingWorker,
  });
  worker.controller = {};
  (
    worker as unknown as {
      register: ReturnType<typeof vi.fn>;
    }
  ).register = vi.fn(async () => reg);

  const mod = await import("./offline-worker");
  const seen: boolean[] = [];
  const unsubscribe = mod.subscribeOfflineUpdate((waiting) => {
    seen.push(waiting !== null);
  });
  mod.keepPagesOffline("en");
  await settle();

  installingWorker.state = "activating";
  installingWorker.dispatchEvent(new Event("statechange"));
  expect(seen.some(Boolean)).toBe(false);

  unsubscribe();
});
