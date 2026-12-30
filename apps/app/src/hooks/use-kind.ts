import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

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

/**
 * The search text the visitor typed (`?q=`). Lives in the address alongside
 * `?kind=` and `?saved=1` so the list and map share it. The exported page is
 * the whole list: a query counts once the page is open.
 */
export function usePlaceQuery(): [string, (q: string) => void] {
  const { q } = useLocalSearchParams<{ q?: string | string[] }>();
  const router = useRouter();
  const open = useOpen();
  return [
    open && typeof q === "string" ? q : "",
    (next) => router.setParams({ q: next.trim() ? next : undefined }),
  ];
}

/**
 * Local search input state kept in sync with `?q=`. Typing updates local
 * state immediately and writes the URL param; pending sent values are tracked
 * so delayed router echoes of earlier keystrokes cannot overwrite newer text,
 * while external URL changes (hydration, Back/Forward, links) still apply.
 */
export function useSyncedPlaceQuery(): [
  string,
  (q: string) => void,
  () => void,
] {
  const [urlQuery, setUrlQuery] = usePlaceQuery();
  const [query, setQuery] = useState(urlQuery);
  const pendingRef = useRef<string[]>([]);

  useEffect(() => {
    const normalized = urlQuery.trim() ? urlQuery : "";
    const idx = pendingRef.current.indexOf(normalized);
    if (idx !== -1) {
      pendingRef.current.splice(0, idx + 1);
      return;
    }
    pendingRef.current.length = 0;
    setQuery((prev) => (prev === urlQuery ? prev : urlQuery));
  }, [urlQuery]);

  const onChange = (next: string) => {
    const normalized = next.trim() ? next : "";
    const currentUrl = urlQuery.trim() ? urlQuery : "";
    if (normalized !== currentUrl) {
      pendingRef.current.push(normalized);
    }
    setQuery(next);
    setUrlQuery(next);
  };

  const reset = () => {
    pendingRef.current.length = 0;
    setQuery("");
  };

  return [query, onChange, reset];
}

/** Clear `kind`, `saved`, and `q` URL params in a single router update. */
export function useClearPlaceFilters(): () => void {
  const router = useRouter();
  return () =>
    router.setParams({ kind: undefined, saved: undefined, q: undefined });
}
