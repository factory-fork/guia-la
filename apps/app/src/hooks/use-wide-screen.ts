import { useSyncExternalStore } from "react";
import { useWindowDimensions } from "react-native";

import { LAYOUT } from "@guia-la/ui/layout";

/** Viewport width at which navigation moves from the bottom bar to the header. */
export const WIDE_BREAKPOINT = LAYOUT.medium;

const NOOP_SUBSCRIBE = () => () => {};

/**
 * True when the viewport is at least `WIDE_BREAKPOINT` pixels wide. Always
 * returns `false` during SSR and initial hydration so static HTML stays
 * mobile-first (one bottom navigation bar) and desktop hydration never
 * mismatches.
 */
export function useIsWideScreen(): boolean {
  const { width } = useWindowDimensions();
  const hydrated = useSyncExternalStore(
    NOOP_SUBSCRIBE,
    () => true,
    () => false,
  );
  return hydrated && width >= WIDE_BREAKPOINT;
}
