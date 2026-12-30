# Intent: shared places search query across list and map

- **Problem:** the places list (`/places`) keeps the search query in local
  component state only, and the map view (`/widgets/places`) has no search box
  at all. Switching between List and Map drops the search query, sharing a link
  with a search query does not work, and the map empty state only appears for
  the favorites filter rather than for zero search/kind matches.
- **Outcome:** the places search query lives in the URL (`?q=`) alongside
  `?kind=` and `?saved=1`. Both the Places List and the Places Map render the
  same accessible search input (`testID="places-search"`), filter results via
  the places widget's `filterPlaces` (accent-insensitive, combined with kind and
  favorites), preserve `?q=` when switching between tabs, show the empty-state
  message and Clear button when any active filter yields zero results, and clear
  `kind`, `saved`, and `q` in one update when Clear is pressed.
- **Affected users and systems:** visitors on web and phone; `use-kind.ts`,
  `places-top.tsx`, `apps/app/src/app/[locale]/places/index.tsx`, and
  `apps/app/src/widget-hosts/places.tsx`.
- **Constraints:** strict D-14 (reuse existing `places.search`,
  `places.searchHint`, `places.noMatch`, `places.noFavorites`, and
  `places.clear` keys in all 6 locales — no hardcoded UI strings); SSR-safe
  static exports (initial HTML stays unfiltered with every place link); widget
  exclusion respected (`apps/app/src/widget-hosts/places.tsx` never imports
  `@guia-la/widgets-places` directly); no new npm dependencies or lockfile
  changes (D-24 stop list); theme tokens only.
- **Open questions:** none.
