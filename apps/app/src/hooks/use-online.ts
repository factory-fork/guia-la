import { useSyncExternalStore } from "react";

import { isOnline, subscribeOnline } from "@/lib/net";

/**
 * Tracks browser connectivity on web by reusing `@/lib/net`. Always returns
 * `true` during SSR and initial hydration so static HTML never flashes an
 * offline indicator.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline, () => true);
}
