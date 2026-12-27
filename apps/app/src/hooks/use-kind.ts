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
