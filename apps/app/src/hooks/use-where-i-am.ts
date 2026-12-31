import { useSyncExternalStore } from "react";

import {
  askWhereYouAre,
  canAskWhereYouAre,
  getWhereIAm,
  subscribeWhereIAm,
  type WhereIAmState,
} from "@/lib/where-i-am";

export interface WhereIAm extends WhereIAmState {
  /** Only true on a device that can ask, after the page is open. */
  canLocate: boolean;
  /** One press. Resolves to whether that press found the visitor. */
  locate: () => Promise<boolean>;
}

const nothingChanges = () => () => {};
const neverOnTheServer = () => false;

/**
 * The shared position for the map and the list. Availability is read through
 * a server snapshot of "no", so the static export and the first render agree
 * (no hydration error), and a native app, with no navigator.geolocation,
 * shows no button.
 */
export function useWhereIAm(): WhereIAm {
  const state = useSyncExternalStore(
    subscribeWhereIAm,
    getWhereIAm,
    getWhereIAm,
  );
  const canLocate = useSyncExternalStore(
    nothingChanges,
    canAskWhereYouAre,
    neverOnTheServer,
  );
  return {
    ...state,
    canLocate,
    locate: askWhereYouAre,
  };
}
