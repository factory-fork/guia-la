# Intent: map back-to-place link and place offline note

- **Problem:** Issue #224 asks that place pages and the map link both ways,
  that going back from the map returns to the same place, and that without a
  signal the page says what still works. Place pages already open the map with
  `?place=<slug>` and offer directions, and map pins open place pages, but two
  gaps remain: the map shows no explicit link back to the focused place, and
  the place page gives no offline-capabilities note explaining what still works
  without a signal (saved place details, offline photos, drawn map) versus
  what needs a signal or offline maps (opening directions in an external maps
  app).
- **Outcome:**
  1. When the map view is opened with `?place=<slug>` matching a place in the
     loaded guide (including on reloads, direct links, or when a filter hides
     the pin), an explicit localized "Back to `<place>`" link returns straight
     to `/${locale}/places/${slug}`.
  2. When the place detail page is offline (`state.offline` is true), it shows
     a concise localized note explaining what still works without a signal and
     that opening directions in an external maps app needs a signal or offline
     maps.
- **Affected users and systems:** visitors moving between a place page and the
  map view, especially on spotty or absent mobile signal; `apps/app` map host
  (`places.tsx`), new `MapBackLink` component, place detail route
  (`[slug].tsx`), and all six UI locale catalogs.
- **Constraints:** no new npm dependencies or lockfile changes; no raw color
  literals outside `packages/ui/src/theme/`; all user-facing strings in all six
  locales (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`, D-14); minimum touch target
  height (`MIN_HIT_TARGET` via `linkTargetStyle`); minimal isolated edit to
  `apps/app/src/widget-hosts/places.tsx` for easy merging alongside #221;
  do not alter `package.json`, `pnpm-lock.yaml`, `.github/workflows/`,
  `privacy.tsx`, `apps/app/src/lib/bottom-bar.ts`, or visual baselines.
- **Open questions:** none.
