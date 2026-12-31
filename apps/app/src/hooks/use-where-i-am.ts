import { useSyncExternalStore } from "react";

import {
  askWhereYouAre,
  canAskWhereYouAre,
  getWhereIAm,
  getWhereIAmAnswers,
  subscribeWhereIAm,
  type WhereIAmState,
} from "@/lib/where-i-am";

export interface WhereIAm extends WhereIAmState {
  /** Only true on a device that can ask, after the page is open. */
  canLocate: boolean;
  /** How many successful answers so far: one per press, even the same place. */
  answers: number;
  locate: () => void;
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
  // Subscribed like the state: the React Compiler keeps the result of a plain
  // call, and the map would never hear of the next press.
  const answers = useSyncExternalStore(
    subscribeWhereIAm,
    getWhereIAmAnswers,
    getWhereIAmAnswers,
  );
  const canLocate = useSyncExternalStore(
    nothingChanges,
    canAskWhereYouAre,
    neverOnTheServer,
  );
  return {
    ...state,
    canLocate,
    answers,
    locate: askWhereYouAre,
  };
}
