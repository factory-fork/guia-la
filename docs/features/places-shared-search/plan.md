# Plan: shared places search query across list and map

## Files that change

New files:
- `docs/features/places-shared-search/{intent.md,spec.md,plan.md}`.
- `docs/evidence/2026-12/places-shared-search/runs.txt`.
- `apps/app/src/components/places-shared-search.dom.test.tsx` — red-first unit
  and DOM tests covering `usePlaceQuery`, `useClearPlaceFilters`, `PlacesTop`
  cross-tab `?q=` preservation, `PlacesList` URL sync, and `PlacesHost` search
  filtering/empty state/clear.
- `apps/app/src/hooks/use-synced-place-query.dom.test.tsx` — regression
  tests. Red before the fix: duplicate coalesced `a`→`ab`→`a`, typing on after
  an edit back to the committed value (added in round 3, red against 97f7911),
  and delayed pre-clear echoes after Clear on both `PlacesList` and
  `PlacesHost`. Green before and after, kept as guards: returning to a committed
  URL while edits are in flight, and lagging in-order echoes.
- `packages/widgets/places/src/map-keyboard.test.tsx` and
  `apps/app/src/components/kind-chips-keyboard.dom.test.tsx` — red-first: with
  the phone keyboard open, the first tap reaches the map's buttons and the
  kind chips.

Modified files:
- `apps/app/src/hooks/use-kind.ts` — add SSR-safe `usePlaceQuery()`, add
  `useSyncedPlaceQuery()` (FIFO array retiring through `lastIndexOf` so
  coalesced duplicate edits settle cleanly, queueing return edits while edits
  are in flight, queueing `""` in `reset()` so delayed pre-clear echoes cannot
  undo Clear, and bailing out when `prev === urlQuery`), and update
  `useClearPlaceFilters()` to clear `{ kind: undefined, saved: undefined, q: undefined }`.
- `packages/widgets/places/src/map.tsx` — both scroll views let a tap through
  while the search keyboard is open.
- `apps/app/src/components/places-top.tsx` — same for the kind chips; accept optional `searchQuery?: string`
  on `PlacesTop` and export shared `PlaceSearchInput`.
- `apps/app/src/app/[locale]/places/index.tsx` — sync search input with
  `usePlaceQuery()`, pass `searchQuery={query}` to `PlacesTop`, reuse
  `PlaceSearchInput`, clear local query + URL filters on Clear.
- `apps/app/src/widget-hosts/places.tsx` — add `filterPlaces` to `PlacesWidget`,
  read and sync `usePlaceQuery()`, render `PlaceSearchInput` in header, pass
  `searchQuery={query}` to `PlacesTop`, filter map pins and `StillMap` via
  `widget.filterPlaces`, and show empty state + Clear when any active filter
  matches zero places.
- `apps/app/src/widget-hosts/places.dom.test.tsx` — add `filterPlaces` to the
  mock `PlacesWidget` fixture using `flagshipRegistry.places.filterPlaces`.
- `apps/app/src/components/favorites.dom.test.tsx` — add `filterPlaces` to the
  two mock `PlacesWidget` fixtures using `flagshipRegistry.places.filterPlaces`.

## Order of work (TDD)

1. Commit D-15 docs + failing tests (`places-shared-search.dom.test.tsx`) first;
   capture verbatim RED vitest output.
2. Implement `use-kind.ts`, `places-top.tsx`, `places/index.tsx`,
   `widget-hosts/places.tsx`, and update mock `PlacesWidget` fixtures in
   `places.dom.test.tsx` and `favorites.dom.test.tsx`.
3. Run `pnpm compose --profile cotijuba-web` and targeted vitest suites (GREEN).
4. Run `pnpm i18n:check`, `pnpm typecheck`, `eslint`, `prettier --check`, and
   `CHECK_DOCS_ONLY=1 ./scripts/check.sh`.
5. Save verbatim RED/GREEN/verification outputs to
   `docs/evidence/2026-12/places-shared-search/runs.txt` and commit.
6. Push branch and open PR (`Closes #221`).

## Risks

- **Typing race with async router updates**: naive `useEffect(() => setQuery(urlQuery))`
  could clobber fast typing if an older `?q=` update echoes back. Avoided by
  tracking pending sent values in a ref and only adopting external `urlQuery`
  changes.
- **Widget exclusion boundary**: `apps/app/src/widget-hosts/places.tsx` must
  receive `filterPlaces` via the `PlacesWidget` prop rather than importing
  `@guia-la/widgets-places` directly.
- **SSR / static export hydration**: `usePlaceQuery()` returns `""` before
  client hydration via `useOpen()`, preserving all place links in exported HTML.
- **Mock router divergence**: `places-journey.dom.test.tsx` replaces params
  wholesale in `setParams` and does not rerender; keeping local state updated
  immediately preserves existing test behavior and keeps typing responsive.

## Tests that prove it

- `apps/app/src/components/places-shared-search.dom.test.tsx` (new)
- `apps/app/src/hooks/use-synced-place-query.dom.test.tsx` (new)
- `apps/app/src/components/places-journey.dom.test.tsx`
- `apps/app/src/components/favorites.dom.test.tsx`
- `apps/app/src/widget-hosts/places.dom.test.tsx`
- `packages/widgets/places/`
