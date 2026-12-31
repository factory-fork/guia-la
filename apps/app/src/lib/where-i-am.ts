/**
 * Where the visitor is, for this page session only: the map asks, and the
 * places list reads the same value. It lives in memory and is never written
 * to the address, storage, a cache, a log or a request; a reload forgets it.
 */
export type WhereIAmStatus = "idle" | "locating" | "refused" | "unavailable";

export interface WhereIAmState {
  status: WhereIAmStatus;
  position?: { lat: number; lng: number };
}

/** GeolocationPositionError.PERMISSION_DENIED. */
const PERMISSION_DENIED = 1;

let state: WhereIAmState = { status: "idle" };
const listeners = new Set<() => void>();

function set(next: WhereIAmState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function subscribeWhereIAm(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWhereIAm(): WhereIAmState {
  return state;
}

/** Back to "I don't know": a reload, or the next test. */
export function resetWhereIAm(): void {
  set({ status: "idle" });
}

/**
 * Whether this device can ask at all. It only looks for the property: no
 * position is requested, and navigator.permissions is never touched.
 */
export function canAskWhereYouAre(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

/** One position request per press; a press while waiting does nothing. */
export function askWhereYouAre(): void {
  if (state.status === "locating") return;
  if (!canAskWhereYouAre()) {
    set({ position: state.position, status: "unavailable" });
    return;
  }
  set({ position: state.position, status: "locating" });
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      set({
        status: "idle",
        position: { lat: coords.latitude, lng: coords.longitude },
      }),
    (error) =>
      set({
        // A failed press never loses a position already known.
        position: getWhereIAm().position,
        status: error.code === PERMISSION_DENIED ? "refused" : "unavailable",
      }),
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
  );
}
