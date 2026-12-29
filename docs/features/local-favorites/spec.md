# Spec: local favorites without an account

Related: issue #232, #210, #221, decision D-13b, D-14, D-15, D-24.

## Storage & Sync (`apps/app/src/lib/favorites.ts`, `apps/app/src/hooks/use-favorites.ts`)

1. Storage key is scoped per destination: `guia-la:favorites:<destinationId>`.
2. Stored value is a JSON array of unique, non-empty `place.id` strings.
3. On web, uses `window.localStorage` wrapped in `try/catch`. When `localStorage`
   is unavailable or throws (SSR, private mode, native), falls back to an
   in-memory map keyed by storage key so toggling still works for the session.
4. Corrupted, non-array, or invalid JSON entries degrade cleanly to `[]` without
   throwing.
5. Cross-component and cross-tab sync: an in-memory listener registry notifies
   all mounted hooks for the same destination on write, and a `storage` event
   listener notifies hooks when another tab modifies or clears the key.
6. Hydration safety: the initial SSR / static export render returns `[]` so raw
   HTML retains every place link and avoids hydration mismatches. Saved IDs
   hydrate in `useEffect` on the client.
7. Stale ID handling: `filterActiveFavoriteIds(savedIds, validIds)` drops any
   stored ID absent from the current dataset without throwing or inflating the
   displayed Favorites count.
8. Zero network transmission: favorites are never sent to any server, API, or
   analytics endpoint (D-13b).

## Filter Query State (`apps/app/src/hooks/use-kind.ts`)

1. `useSavedFilter()` reads `?saved=1` from `useLocalSearchParams` after client
   hydration (`useOpen()`), matching `useKind()`.
2. `PlacesTop` preserves both `kind` and `saved=1` in the `list-link` and
   `map-link` URLs (`?kind=...&saved=1`, `?saved=1`, `?kind=...`, or empty).
3. Clearing filters resets `query`, `kind`, and `saved` in a single
   `router.setParams({ kind: undefined, saved: undefined })` call so params
   never race.

## UI & Accessibility

1. **Icon (`apps/app/src/components/icon.tsx`)**: adds a `favorite` heart SVG
   path and an optional `filled?: boolean` prop (default `false`).
2. **FavoriteButton (`apps/app/src/components/favorite-button.tsx`)**:
   - `role="button"` with `aria-pressed={saved}` (never `aria-selected` on a
     button, to satisfy `aria-allowed-attr`).
   - Minimum 44x44 hit target (`MIN_HIT_TARGET`).
   - Theme tokens only (no raw hex/rgb literals).
   - `variant="icon"` (used on `PlaceCard`): circular badge (`colors.bar` /
     `colors.onBar` when unsaved, `colors.highlight` / `colors.onHighlight` when
     saved) with `accessibilityLabel` naming both action and place name.
   - `variant="pill"` (used on `PlaceDetail`): matches the adjacent action pills
     (`colors.soft` + `colors.border` / `colors.text` when unsaved;
     `colors.primary` / `colors.onPrimary` when saved) with visible text whose
     exact wording prefixes the `accessibilityLabel` (WCAG 2.5.3
     Label-in-Name).
3. **PlaceCard (`apps/app/src/components/place-card.tsx`)**:
   - Structured as an outer `View` container with `<Link><Pressable>` and
     `<FavoriteButton variant="icon" />` as **siblings** (no nested interactive
     HTML elements).
   - The `<Link>` accessible name and `testID="place-${place.slug}"` remain
     unchanged.
4. **Places List (`apps/app/src/app/[locale]/places/index.tsx`)**:
   - Renders a Favorites toggle chip (`testID="filter-favorites"`,
     `role="button"`, `aria-pressed={saved}`) in the filter bar beside the
     category `radiogroup` (keeps `role="radio"` count equal to `kinds.size + 1`).
   - Renders the chip even when a destination has fewer than 2 categories.
   - Displays `places.favorites` when active saved count is 0 and
     `places.favoritesCount` (pluralized) when active saved count > 0.
   - When `savedOnly` matches 0 places, displays `places.noFavorites` (if 0
     active favorites exist) or `places.noMatch` (if favorites exist but search/
     kind excludes them) along with a `places.clear` button.
5. **Place Detail (`apps/app/src/app/[locale]/places/[slug].tsx`)**:
   - Renders `<FavoriteButton variant="pill" testID="place-favorite" />` inside
     the action row alongside `see-on-map` and `directions`.
6. **Places Map Host (`apps/app/src/widget-hosts/places.tsx`)**:
   - Filters `shown` places (and therefore both street-map pins and drawn-map
     dots) by `savedOnly` and `kind`.
   - Passes `saved={savedOnly}` to `PlacesTop` and Favorites toggle props to
     `KindChips`.
   - When `savedOnly && shown.length === 0`, renders the empty message and
     `places.clear` button in the header.
7. **Privacy Page (`apps/app/src/app/[locale]/privacy.tsx`)**:
   - Updates `CHANGED_ON` to `new Date(2026, 11, 29)`.
   - Updates `privacy.sections.phone.body` in all 6 locales to state that
     favorite places stay only on the visitor's phone and are never sent to any
     server, and clearing site data removes them.

## i18n Keys (all 6 locales: `en`, `pt-BR`, `es`, `fr`, `nl`, `de`)

Under `places`:
- `favorites`, `favoritesCount_one`, `favoritesCount_other`, `noFavorites`
- `saveFavorite`, `removeFavorite`
- `favoriteSave`, `favoriteSaved`, `saveFavoriteLabel`, `removeFavoriteLabel`

Updated under `privacy.sections.phone`:
- `body`
