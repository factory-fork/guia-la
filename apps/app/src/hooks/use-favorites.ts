import { useCallback, useEffect, useMemo, useState } from "react";

import {
  loadFavorites,
  subscribeFavorites,
  toggleFavorite as toggleStoredFavorite,
} from "@/lib/favorites";

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * SSR-safe hook for a destination's locally saved favorite place IDs
 * (issue #232, D-13b).
 *
 * Initial render returns an empty list so static exports contain every place
 * link and never trigger hydration mismatches. Saved IDs hydrate in
 * `useEffect` and stay synchronized across components and browser tabs.
 */
export function useFavorites(destinationId: string) {
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => {
      const next = loadFavorites(destinationId);
      setFavoriteIds((prev) => (sameIds(prev, next) ? prev : next));
    };
    sync();
    return subscribeFavorites(destinationId, sync);
  }, [destinationId]);

  const idSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const isFavorite = useCallback(
    (placeId: string) => idSet.has(placeId),
    [idSet],
  );

  const toggleFavorite = useCallback(
    (placeId: string) => {
      toggleStoredFavorite(destinationId, placeId);
    },
    [destinationId],
  );

  return { favoriteIds, isFavorite, toggleFavorite };
}
