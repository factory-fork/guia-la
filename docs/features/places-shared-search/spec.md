# Spec: shared places search query across list and map

Related: issue #221, #194, decision D-14, D-15, D-24.

## URL Query Hooks (`apps/app/src/hooks/use-kind.ts`)

1. `usePlaceQuery(): [string, (q: string) => void]`
   - Reads `q` from `useLocalSearchParams<{ q?: string }>()`.
   - SSR-safe via `useOpen()`: returns `open && typeof q === "string" ? q : ""`.
   - Ignores non-string values (e.g. duplicate query params yielding `string[]`).
   - Setter calls `router.setParams({ q: next.trim() ? next : undefined })`:
     preserves trailing spaces while typing multi-word queries, and drops `?q=`
     when empty or whitespace-only.
2. `useClearPlaceFilters(): () => void`
   - Clears `kind`, `saved`, and `q` in a single `router.setParams({ kind: undefined, saved: undefined, q: undefined })` call.

## Shared Header & Search Input (`apps/app/src/components/places-top.tsx`)

1. `PlacesTop` accepts optional `searchQuery?: string`.
   - When `searchQuery?.trim()` is non-empty, adds `params.set("q", searchQuery.trim())`
     to `URLSearchParams` so `list-link` and `map-link` preserve `?q=` alongside
     `?kind=` and `?saved=1`.
   - When empty or whitespace-only, omits `q` from the URL.
2. `PlaceSearchInput` (shared by both List and Map) renders the accessible
   search input with:
   - `testID="places-search"`
   - `accessibilityLabel={t("places.search")}`
   - `placeholder={t("places.searchHint")}`
   - `inputMode="search"`, `autoCorrect={false}`
   - Search icon positioned using theme tokens (`colors`, `radius`, `spacing`,
     `MIN_HIT_TARGET`).

## Places List (`apps/app/src/app/[locale]/places/index.tsx`)

1. Reads `[urlQuery, setUrlQuery] = usePlaceQuery()`.
2. Keeps typing responsive via local state initialized from `urlQuery` and
   synced when `urlQuery` changes externally (client hydration, Back/Forward,
   navigation), while avoiding stale echo overwrites while typing.
3. Passes `searchQuery={query}` to `PlacesTop`.
4. Pressing `places.clear` resets local query to `""` and calls `clearFilters()`
   to clear `{ kind: undefined, saved: undefined, q: undefined }`.

## Places Map Host (`apps/app/src/widget-hosts/places.tsx`)

1. Extends `PlacesWidget` interface with `filterPlaces` (structurally matching
   `@guia-la/widgets-places`'s `filterPlaces` without importing the widget
   package from `apps/app`).
2. Reads `[urlQuery, setUrlQuery] = usePlaceQuery()`, keeps responsive local
   `query` state synced with `urlQuery` (using the same sync helper as the list).
3. Passes `searchQuery={query}` to `PlacesTop` and renders `PlaceSearchInput`
   in the map header.
4. Filtering pipeline:
   - Filter by active favorites first when `savedOnly` is true.
   - Filter via `widget.filterPlaces` with `{ query, category: kind ?? undefined }`
     against resolved localized `{ name, summary, category, kind, place }`.
   - Feed the filtered set to both `widget.PlacesMap` (`places`), `StillMap`
     (`places`), and `focus`.
5. Empty state:
   - Render empty message (`places.noFavorites` when `savedOnly && savedCount === 0`,
     otherwise `places.noMatch`) and `places.clear` button whenever
     `(savedOnly || query.trim() !== "" || kind !== null) && shown.length === 0`.
   - Pressing Clear resets local query to `""` and calls `clearFilters()`.

## i18n

Reuses existing keys present in all 6 locales (`en`, `pt-BR`, `es`, `fr`, `nl`,
`de`): `places.search`, `places.searchHint`, `places.noMatch`,
`places.noFavorites`, `places.clear`. No new locale keys required.
