import type { Locale } from "@guia-la/core";

type UpdateListener = (waiting: ServiceWorker | null) => void;

const updateListeners = new Set<UpdateListener>();
const trackedRegistrations = new WeakSet<object>();
const observedWorkers = new WeakSet<object>();
const observedWaitingWorkers = new WeakSet<object>();
const dismissedWorkers = new WeakSet<object>();
let waitingWorker: ServiceWorker | null = null;
let reloadingForUpdate = false;
let controllerChangeAttached = false;

function notifyUpdateListeners(): void {
  for (const listener of updateListeners) listener(waitingWorker);
}

function clearWaiting(worker?: ServiceWorker): void {
  if (waitingWorker === null) return;
  if (worker && waitingWorker !== worker) return;
  waitingWorker = null;
  notifyUpdateListeners();
}

function announceWaiting(worker: ServiceWorker | null): void {
  if (worker && dismissedWorkers.has(worker)) return;
  if (worker && typeof worker.addEventListener === "function") {
    if (!observedWaitingWorkers.has(worker)) {
      observedWaitingWorkers.add(worker);
      worker.addEventListener("statechange", () => {
        if (
          worker.state === "activating" ||
          worker.state === "activated" ||
          worker.state === "redundant"
        ) {
          clearWaiting(worker);
        }
      });
    }
  }
  if (waitingWorker === worker) return;
  waitingWorker = worker;
  notifyUpdateListeners();
}

function observeInstalling(worker: ServiceWorker | null | undefined): void {
  if (
    !worker ||
    typeof worker.addEventListener !== "function" ||
    observedWorkers.has(worker)
  ) {
    return;
  }
  observedWorkers.add(worker);
  const check = () => {
    if (worker.state === "installed" && navigator.serviceWorker.controller) {
      announceWaiting(worker);
    }
  };
  check();
  worker.addEventListener("statechange", check);
}

function trackRegistration(registration: ServiceWorkerRegistration): void {
  if (
    !controllerChangeAttached &&
    typeof navigator.serviceWorker.addEventListener === "function"
  ) {
    controllerChangeAttached = true;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      clearWaiting();
    });
  }
  if (registration.waiting && navigator.serviceWorker.controller) {
    announceWaiting(registration.waiting);
  }
  observeInstalling(registration.installing);
  if (
    typeof registration.addEventListener !== "function" ||
    trackedRegistrations.has(registration)
  ) {
    return;
  }
  trackedRegistrations.add(registration);
  registration.addEventListener("updatefound", () => {
    observeInstalling(registration.installing);
  });
}

/** Subscribe to waiting service-worker updates (called immediately with current state). */
export function subscribeOfflineUpdate(listener: UpdateListener): () => void {
  updateListeners.add(listener);
  listener(waitingWorker);
  return () => {
    updateListeners.delete(listener);
  };
}

/**
 * Ask the waiting worker to take over and reload the page once when it does.
 * Returns false when no waiting worker is available.
 */
export function applyOfflineUpdate(
  reload: () => void = () => {
    if (typeof window !== "undefined") window.location.reload();
  },
): boolean {
  if (
    !waitingWorker ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return false;
  }
  const worker = waitingWorker;
  reloadingForUpdate = false;
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    () => {
      if (reloadingForUpdate) return;
      reloadingForUpdate = true;
      reload();
    },
    { once: true },
  );
  worker.postMessage({ type: "apply-update" });
  return true;
}

/** Hide the update notice for the currently waiting worker without reloading. */
export function dismissOfflineUpdate(): void {
  if (waitingWorker) dismissedWorkers.add(waitingWorker);
  waitingWorker = null;
  notifyUpdateListeners();
}

/**
 * Keeps the guide's text on the phone after one visit (D-30 (f), web only).
 * tools/offline writes /sw.js into the export; a build without it, such as
 * the development server, has nothing to register and stays as it is.
 *
 * It waits until the page has finished loading, so saving never competes
 * with what the visitor came to read.
 */
export function keepPagesOffline(locale: Locale): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const start = async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      trackRegistration(registration);
      const { active } = await navigator.serviceWorker.ready;
      active?.postMessage({ type: "save-pages", locale });
      await inCharge();
      keepShownPhotos();
      await keepAnswers(locale);
    } catch (error) {
      console.warn("The guide is not kept for offline use:", error);
    }
  };
  if (document.readyState === "complete") void start();
  else window.addEventListener("load", () => void start(), { once: true });
}

/** On a first visit the worker takes charge of the page a little later. */
function inCharge(): Promise<void> {
  const { serviceWorker } = navigator;
  if (serviceWorker.controller) return Promise.resolve();
  return new Promise((resolve) =>
    serviceWorker.addEventListener("controllerchange", () => resolve(), {
      once: true,
    }),
  );
}

/**
 * On a first visit the page's photos arrive before the worker does. Asking
 * again takes them from the browser's own store and lets the worker keep them.
 */
function keepShownPhotos(): void {
  for (const image of document.querySelectorAll("img")) {
    const { src, naturalWidth } = image;
    if (!src.startsWith(`${location.origin}/photos/`)) continue;
    const keep = () => {
      void fetch(src, { cache: "force-cache" }).catch(() => {});
    };
    // A width means it has loaded. One that is on its way, or that waits to
    // be scrolled to, is kept when it arrives.
    if (naturalWidth > 0) keep();
    else image.addEventListener("load", keep, { once: true });
  }
}

const asked = new Set<Locale>();

/** Longer than a screen waits: a slow answer may still arrive and be kept. */
const KEEP_MS = 10_000;

/**
 * A read that never ends counts as failed, so that a later screen asks again.
 * The previous worker waits without end for an address it hasn't saved.
 */
function inTime<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("no answer in time")), KEEP_MS);
  });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/**
 * Boats, tides and services come from the API, not with the pages. Asking for
 * them once lets the worker keep the answers for a screen that the visitor
 * first opens without signal.
 */
async function keepAnswers(locale: Locale): Promise<void> {
  if (asked.has(locale)) return;
  asked.add(locale);
  // Loaded here, so that the places pages don't start with the API's code.
  const api = await import("@/data/api");
  if (!api.hasApi()) return;
  const answers = await Promise.allSettled([
    inTime(api.readBoatSchedules()),
    inTime(api.readTides({ saved: false })),
    inTime(api.listLocalServices(locale)),
  ]);
  // Without a signal just now: the next screen tries again.
  const failed = (result: PromiseSettledResult<unknown>) =>
    result.status === "rejected" ||
    (result.status === "fulfilled" &&
      typeof result.value === "object" &&
      result.value !== null &&
      "ok" in result.value &&
      result.value.ok === false);
  if (answers.some(failed)) asked.delete(locale);
}
