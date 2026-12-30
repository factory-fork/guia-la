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
 * The place the map was opened for (`?place=`). The exported page knows no
 * place: whatever names it shows once the page is open.
 */
export function useAskedPlace(): string | undefined {
  const { place } = useLocalSearchParams<{ place?: string }>();
  const open = useOpen();
  return open ? place : undefined;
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

const normalizeQuery = (q: string) => (q.trim() ? q : "");

/**
 * Local search input state kept in sync with `?q=`. Typing updates local
 * state immediately and writes the URL param. Expo Router dispatches
 * `setParams` FIFO (and may coalesce intermediate values) without attaching
 * an update ID to `useLocalSearchParams`, so we track pending normalized
 * values in order and retire through `lastIndexOf`:
 * - Lagging in-order echoes are ignored while newer text is still pending.
 * - Coalesced delivery of the latest value (including duplicates like
 *   `a` -> `ab` -> `a`) retires every superseded entry so later external
 *   navigation to `?q=ab` applies cleanly.
 * - `reset()` queues `""` when clearing a committed or in-flight query so
 *   delayed pre-clear echoes cannot undo pressing Clear.
 * Note: without a router update ID, an out-of-order echo identical to a
 * previous keystroke arriving after catch-up cannot be distinguished from
 * external Back navigation without polluting shareable URLs. For the same
 * reason, edits that the router merges into the value the address already had
 * (`a` -> `ab` -> `a` in one update) stay queued until the next change: no
 * link in the app moves from one query to another on the same screen.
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
    const normalized = normalizeQuery(urlQuery);
    const idx = pendingRef.current.lastIndexOf(normalized);
    if (idx !== -1) {
      pendingRef.current.splice(0, idx + 1);
      return;
    }
    pendingRef.current.length = 0;
    setQuery((prev) => (prev === urlQuery ? prev : urlQuery));
  }, [urlQuery]);

  const onChange = (next: string) => {
    const normalized = normalizeQuery(next);
    const currentUrl = normalizeQuery(urlQuery);
    if (normalized !== currentUrl || pendingRef.current.length > 0) {
      pendingRef.current.push(normalized);
    }
    setQuery(next);
    setUrlQuery(next);
  };

  const reset = () => {
    const currentUrl = normalizeQuery(urlQuery);
    if (currentUrl !== "" || pendingRef.current.length > 0) {
      pendingRef.current.push("");
    }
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
