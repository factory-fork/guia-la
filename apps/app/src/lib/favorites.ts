/**
 * Local favorites storage (issue #232, D-13b): keeps favorite place IDs on
 * the visitor's device only, never transmitted to any server or analytics.
 *
 * Scoped per destination so two destinations inside one flagship app never
 * collide. Falls back to an in-memory map when `localStorage` is unavailable
 * or throws (SSR, private mode, native).
 */

export type FavoritesStorage = Pick<Storage, "getItem" | "setItem">;

const KEY_PREFIX = "guia-la:favorites:";

const memoryStore = new Map<string, string[]>();
const dirtyKeys = new Set<string>();
const listeners = new Map<string, Set<() => void>>();

/** Storage key for one destination's favorite place IDs. */
export function favoritesStorageKey(destinationId: string): string {
  return `${KEY_PREFIX}${destinationId}`;
}

function getBrowserStorage(): FavoritesStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeIds(ids: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Parse a stored JSON string into unique, non-empty place IDs. */
export function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeIds(parsed);
  } catch {
    return [];
  }
}

/** Read favorite place IDs for a destination. */
export function loadFavorites(
  destinationId: string,
  storage: FavoritesStorage | null = getBrowserStorage(),
): string[] {
  const key = favoritesStorageKey(destinationId);
  if (storage && !dirtyKeys.has(key)) {
    try {
      const parsed = parseFavorites(storage.getItem(key));
      memoryStore.set(key, parsed);
      return [...parsed];
    } catch {
      // Fall back to the in-memory store when storage reads throw.
    }
  }
  return [...(memoryStore.get(key) ?? [])];
}

function notify(destinationId: string): void {
  const set = listeners.get(destinationId);
  if (!set) return;
  for (const listener of set) listener();
}

/** Persist unique favorite place IDs and notify same-tab subscribers. */
export function saveFavorites(
  destinationId: string,
  ids: readonly string[],
  storage: FavoritesStorage | null = getBrowserStorage(),
): string[] {
  const key = favoritesStorageKey(destinationId);
  const next = normalizeIds(ids);
  memoryStore.set(key, next);
  if (storage) {
    try {
      storage.setItem(key, JSON.stringify(next));
      dirtyKeys.delete(key);
    } catch {
      // Keep the in-memory snapshot authoritative until a write succeeds.
      dirtyKeys.add(key);
    }
  }
  notify(destinationId);
  return [...next];
}

/** Add a place ID if missing, or remove it if already favorited. */
export function toggleFavorite(
  destinationId: string,
  placeId: string,
  storage: FavoritesStorage | null = getBrowserStorage(),
): string[] {
  const current = loadFavorites(destinationId, storage);
  const next = current.includes(placeId)
    ? current.filter((id) => id !== placeId)
    : [...current, placeId];
  return saveFavorites(destinationId, next, storage);
}

/** Drop stored favorite IDs that are no longer present in the dataset. */
export function filterActiveFavoriteIds(
  savedIds: readonly string[],
  validIds: ReadonlySet<string>,
): string[] {
  return normalizeIds(savedIds).filter((id) => validIds.has(id));
}

/**
 * Subscribe to changes for one destination's favorites across components and
 * browser tabs (via the `storage` event).
 */
export function subscribeFavorites(
  destinationId: string,
  listener: () => void,
): () => void {
  const key = favoritesStorageKey(destinationId);
  let set = listeners.get(destinationId);
  if (!set) {
    set = new Set();
    listeners.set(destinationId, set);
  }
  set.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === key) {
      if (event.key === null) {
        memoryStore.delete(key);
        dirtyKeys.delete(key);
      }
      listener();
    }
  };
  const hasWindow = typeof window !== "undefined";
  if (hasWindow) {
    window.addEventListener("storage", onStorage);
  }

  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listeners.delete(destinationId);
    }
    if (hasWindow) {
      window.removeEventListener("storage", onStorage);
    }
  };
}
