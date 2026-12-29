/**
 * Home-screen install eligibility, engagement tracking, and dismissal
 * persistence (issue #233, web only). Zero network traffic, zero push
 * notifications; every storage call is wrapped so private browsing or full
 * storage never throws.
 */

export const MIN_ENGAGED_PAGES = 2;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type InstallMode = "none" | "native" | "ios";

const memoryDismissed = new Set<string>();
const memoryVisits = new Map<string, Set<string>>();

export function installDismissedKey(destinationId: string): string {
  return `guia-la:install-dismissed:${destinationId}`;
}

function installVisitsKey(destinationId: string): string {
  return `guia-la:install-pages:${destinationId}`;
}

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function normalizePagePath(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/)[0] ?? "";
  if (withoutQuery.length > 1) return withoutQuery.replace(/\/+$/, "");
  return withoutQuery || "/";
}

/** Whether the guide is already running installed without browser bars. */
export function isStandalone(win?: {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean };
}): boolean {
  const target = win ?? (typeof window !== "undefined" ? window : undefined);
  if (!target) return false;
  try {
    if (target.matchMedia?.("(display-mode: standalone)").matches === true) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors in restricted environments.
  }
  return (
    (target.navigator as { standalone?: boolean } | undefined)?.standalone ===
    true
  );
}

/**
 * Detect iOS Safari (including touch-capable iPadOS Safari reporting a
 * Macintosh user agent). Excludes Chrome, Firefox, Edge, and Opera on iOS,
 * which cannot show Safari's Share -> Add to Home Screen flow.
 */
export function isIosSafari(
  userAgent?: string,
  maxTouchPoints?: number,
): boolean {
  const ua =
    userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const touchPoints =
    maxTouchPoints ??
    (typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0);
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
  if (!isIosDevice) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|FBIOS|Instagram/i.test(ua)) return false;
  return /Safari/i.test(ua);
}

/** Whether the visitor already dismissed or refused the offer for this destination. */
export function isInstallDismissed(
  destinationId: string,
  storage: StorageLike | null = browserStorage(),
): boolean {
  const key = installDismissedKey(destinationId);
  if (storage) {
    try {
      return storage.getItem(key) === "1";
    } catch {
      return memoryDismissed.has(key);
    }
  }
  return memoryDismissed.has(key);
}

/** Permanently suppress the install offer for this destination on this device. */
export function markInstallDismissed(
  destinationId: string,
  storage: StorageLike | null = browserStorage(),
): void {
  const key = installDismissedKey(destinationId);
  if (storage) {
    try {
      storage.setItem(key, "1");
      return;
    } catch {
      // Fall back to in-memory dismissal for the current page session.
    }
  }
  memoryDismissed.add(key);
}

/**
 * Record a visited page path (capped at MIN_ENGAGED_PAGES entries) and return
 * the number of distinct paths seen for this destination.
 */
export function recordPageVisit(
  destinationId: string,
  pathname: string,
  storage: StorageLike | null = browserStorage(),
): number {
  const normalized = normalizePagePath(pathname);
  const key = installVisitsKey(destinationId);
  let visited: Set<string>;
  let readFromStorage = false;

  if (storage) {
    try {
      const raw = storage.getItem(key);
      visited = new Set<string>();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === "string") visited.add(normalizePagePath(item));
          }
        }
      }
      readFromStorage = true;
    } catch {
      visited = new Set(memoryVisits.get(key) ?? []);
    }
  } else {
    visited = new Set(memoryVisits.get(key) ?? []);
  }

  visited.add(normalized);
  const capped = [...visited].slice(-MIN_ENGAGED_PAGES);

  if (readFromStorage && storage) {
    try {
      storage.setItem(key, JSON.stringify(capped));
      return visited.size;
    } catch {
      // Fall back to in-memory set when writes fail.
    }
  }

  memoryVisits.set(key, new Set(capped));
  return visited.size;
}

/** Decide which install banner variant (if any) to show right now. */
export function resolveInstallMode(input: {
  platform: string;
  standalone: boolean;
  dismissed: boolean;
  visitedCount: number;
  hasDeferredPrompt: boolean;
  iosSafari: boolean;
}): InstallMode {
  if (input.platform !== "web") return "none";
  if (input.standalone) return "none";
  if (input.dismissed) return "none";
  if (input.visitedCount < MIN_ENGAGED_PAGES) return "none";
  if (input.hasDeferredPrompt) return "native";
  if (input.iosSafari) return "ios";
  return "none";
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let captured = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Listen for `beforeinstallprompt` and `appinstalled` once per page load.
 * Safe and idempotent to call multiple times or outside the browser.
 */
export function captureInstallPrompt(): void {
  if (captured || typeof window === "undefined") return;
  captured = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
}

export function hasDeferredInstallPrompt(): boolean {
  return deferredPrompt !== null;
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  captureInstallPrompt();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Trigger the browser's native install prompt and permanently silence the
 * offer afterwards whether accepted or declined.
 */
export async function triggerNativeInstall(
  destinationId: string,
): Promise<"accepted" | "dismissed" | "unavailable"> {
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  markInstallDismissed(destinationId);
  notify();
  if (!promptEvent) return "unavailable";
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    return choice.outcome;
  } catch {
    return "dismissed";
  }
}

export function dismissInstallPrompt(destinationId: string): void {
  deferredPrompt = null;
  markInstallDismissed(destinationId);
  notify();
}
