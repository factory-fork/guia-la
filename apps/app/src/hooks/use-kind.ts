import { useLocalSearchParams, useRouter } from "expo-router";
import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False in the exported page and while the browser takes it over. */
const useOpen = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/**
 * The kind of place the visitor picked. It lives in the address (`?kind=`),
 * so the list and the map share it and a filtered list has a link. The
 * exported page is the whole list: a kind counts once the page is open.
 */
export function useKind(): [string | null, (kind: string | null) => void] {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const router = useRouter();
  const open = useOpen();
  return [
    (open && kind) || null,
    (next) => router.setParams({ kind: next ?? undefined }),
  ];
}

/**
 * Whether the visitor is viewing saved favorites only (`?saved=1`).
 * Lives in the address alongside `?kind=` so list and map share it.
 */
export function useSavedFilter(): [boolean, (saved: boolean) => void] {
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const router = useRouter();
  const open = useOpen();
  return [
    open && saved === "1",
    (next) => router.setParams({ saved: next ? "1" : undefined }),
  ];
}

/** Clear both `kind` and `saved` URL params in a single router update. */
export function useClearPlaceFilters(): () => void {
  const router = useRouter();
  return () => router.setParams({ kind: undefined, saved: undefined });
}
