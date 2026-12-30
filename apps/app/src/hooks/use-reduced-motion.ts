import { useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform } from "react-native";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function getServerSnapshot(): boolean {
  return false;
}

function getWebSnapshot(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribeWeb(onChange: () => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }
  if (typeof media.addListener === "function") {
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }
  return () => {};
}

let nativeReduced = false;
const nativeListeners = new Set<() => void>();
let nativeSubscription: { remove: () => void } | null = null;
let nativeGeneration = 0;

function notifyNative(enabled: boolean) {
  const next = Boolean(enabled);
  if (next === nativeReduced) return;
  nativeReduced = next;
  for (const listener of nativeListeners) listener();
}

function getNativeSnapshot(): boolean {
  return nativeReduced;
}

function subscribeNative(onChange: () => void): () => void {
  nativeListeners.add(onChange);
  if (!nativeSubscription) {
    const generation = ++nativeGeneration;
    let eventSeen = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (generation !== nativeGeneration || eventSeen) return;
        notifyNative(enabled);
      })
      .catch(() => {});
    nativeSubscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        eventSeen = true;
        notifyNative(enabled);
      },
    );
  }
  return () => {
    nativeListeners.delete(onChange);
    if (nativeListeners.size === 0 && nativeSubscription) {
      nativeGeneration += 1;
      nativeSubscription.remove();
      nativeSubscription = null;
    }
  };
}

/**
 * SSR-safe preference for reduced motion.
 * - During SSR (no `window`), returns `false` to avoid hydration mismatches.
 * - On web, reads `window.matchMedia("(prefers-reduced-motion: reduce)")` and
 *   listens for live `change` events (with legacy `addListener` fallback).
 * - On native, reads `AccessibilityInfo.isReduceMotionEnabled()` and listens
 *   for `reduceMotionChanged` events without letting stale queries overwrite
 *   newer events or later subscriptions.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    Platform.OS === "web" ? subscribeWeb : subscribeNative,
    Platform.OS === "web" ? getWebSnapshot : getNativeSnapshot,
    getServerSnapshot,
  );
}
