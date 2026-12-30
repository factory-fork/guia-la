# Spec: map back-to-place link and place offline note

## 1. Explicit "Back to `<place>`" link on the map

- **Trigger:** `?place=<slug>` on the map screen (`apps/app/src/widget-hosts/places.tsx`).
- **Resolution:** look up `focusedPlace = places.find(({ slug }) => slug === place)`
  against the full loaded `places` list (not only the filtered `shown` subset),
  so even when a kind or favorites filter hides the pin, the visitor still has
  an explicit way back to the place they came from.
- **Reloads and direct links:** because resolution reads the URL query param
  `place`, it survives page reloads and direct links. The exported page has no
  query, so the link appears once the page is open (`useAskedPlace` in
  `use-kind.ts`, like `kind` and `saved`): React must find the page it was sent.
- **Unknown or missing slug:** when `place` is omitted or matches no loaded
  place, render nothing.
- **Component:** `apps/app/src/components/map-back-link.tsx` (`MapBackLink`):
  - Props: `{ locale: Locale; slug: string; label: string; badge?: ReactNode }`.
  - Wraps `<Link href={`/${locale}/places/${slug}` as Href} asChild>` around a
    `<Pressable testID="map-back-to-place">` using flattened
    `linkTargetStyle(tokens)` (preserving `MIN_HIT_TARGET` and avoiding array
    styles under `Link asChild`), containing a back arrow `<Icon name="back" />`
    and `<Text variant="label">` with `label`, rendered beside an optional
    `badge` in a wrapping horizontal row.
  - When `resolveContent` falls back to the destination's default locale
    (`isFallback: true`), `places.tsx` passes
    `<ShowingOriginalBadge locale={focusedContent.locale} />` as `badge` while
    keeping the route `locale` unchanged in the link `href`.
  - Sets `accessibilityLabel={label}`.
  - Uses only theme tokens (`colors.primary`, `spacing.*`).
- **Placement:** rendered inside `PlacesMap`'s `header` immediately below
  `<PlacesTop />`.
- **Locale key:** `places.backToPlace` (`"Back to {{name}}"` and equivalents
  in `pt-BR`, `es`, `fr`, `nl`, `de`), interpolated with the resolved localized
  place name (`resolveContent(focusedPlace, locale, destination.defaultLocale).name`).
- **Pin focus unchanged:** `focus` passed to `PlacesMap` continues to check
  `shown`, so the map only focuses a visible pin.

## 2. Offline-capabilities note on the place page

- **Trigger:** `state.offline === true` on `apps/app/src/app/[locale]/places/[slug].tsx`.
- **Visibility:** rendered only when `state.offline` is true; absent when online.
  Web only for now: `isOnline()` always answers true on iOS and Android.
- **Element:** `<View testID="place-offline-note" role="note">` containing
  `<Text variant="bodySmall">` with `t("places.offlineNoteWithMap")` when a
  drawn map is shown for this place (`Boolean(map && spotOn(map, place.location))`),
  or `t("places.offlineNote")` otherwise (so destinations without a drawn map,
  such as Serra, and places outside the drawn map bounds do not promise a drawn
  map that is not shown).
  - Uses `role="note"` so it does not duplicate the existing `role="status"`
    live region provided by `<OfflineHint visible={state.offline} />`.
  - Styled strictly with theme tokens (`colors.soft`, `colors.border`,
    `colors.text`, `radius.md`, `spacing.*`).
- **Placement:** inside the place detail column right below the action buttons
  row (`see-on-map`, `directions`, `place-favorite`).
- **Content:** states clearly that without a signal, saved place details,
  offline photos (and the drawn map, only when shown for this place) still
  work, and that opening directions in an external maps app needs a signal or
  offline maps.
- **Locale keys:** `places.offlineNote` and `places.offlineNoteWithMap` in all
  6 locales (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`).

## 3. Locale catalogs

Every one of `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json` adds:

- `places.backToPlace`
- `places.offlineNote`
- `places.offlineNoteWithMap`
