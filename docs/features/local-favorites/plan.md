# Plan: local favorites without an account

## Files that change

New files:
- `apps/app/src/lib/favorites.ts` — destination-scoped storage, memory
  fallback, dedupe, stale-ID filtering, cross-component and `storage` event
  subscription.
- `apps/app/src/lib/favorites.test.ts` — unit tests for the storage module.
- `apps/app/src/hooks/use-favorites.ts` — SSR-safe hydration hook backed by
  `favorites.ts`.
- `apps/app/src/components/favorite-button.tsx` — accessible toggle button
  (`icon` and `pill` variants, token-only styling).
- `apps/app/src/components/favorites.dom.test.tsx` — DOM tests covering card,
  detail, list, map host, hydration, stale IDs, and privacy page.
- `docs/features/local-favorites/{intent.md,spec.md,plan.md}`.
- `docs/evidence/2026-12/local-favorites/runs.txt`.

Modified files:
- `apps/app/src/hooks/use-kind.ts` — add `useSavedFilter()` sharing `useOpen()`.
- `apps/app/src/components/icon.tsx` — add `favorite` path and optional
  `filled` prop.
- `apps/app/src/components/place-card.tsx` — sibling `FavoriteButton` outside
  `<Link>` (no nested interactive elements).
- `apps/app/src/components/places-top.tsx` — preserve `?saved=1` in view switch
  links and add Favorites toggle chip in `KindChips`.
- `apps/app/src/app/[locale]/places/index.tsx` — wire `useFavorites`,
  `useSavedFilter`, stale-ID filtering, empty-favorites state, and clear button.
- `apps/app/src/app/[locale]/places/[slug].tsx` — wire `FavoriteButton` pill in
  the action row.
- `apps/app/src/widget-hosts/places.tsx` — filter map pins/dots by favorites,
  share `?saved=1` with list, show empty-favorites notice when 0 match.
- `apps/app/src/app/[locale]/privacy.tsx` — bump `CHANGED_ON` to `2026-12-29`.
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json` — add all `places.*`
  favorite keys and update `privacy.sections.phone.body`.

## Order of work (TDD)

1. Write docs and failing unit + DOM tests; run vitest (red); commit red.
2. Implement `favorites.ts`, `use-favorites.ts`, `useSavedFilter()`, `Icon`,
   `FavoriteButton`, `PlaceCard`, `PlacesTop`, `places/index.tsx`,
   `places/[slug].tsx`, `widget-hosts/places.tsx`, `privacy.tsx`, and all 6
   locale catalogs.
3. Run targeted vitest (green).
4. Run `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh`.
5. Run `NO_COLOR=1 pnpm check:ci --only s1,credentials,widgets-cotijuba-web,a11y-storybook,a11y-app`.
6. Save verbatim outputs to `docs/evidence/2026-12/local-favorites/runs.txt` and
   commit.

## Risks

- **Privacy wording change**: `apps/app/src/app/[locale]/privacy.tsx` states the
  owner's promise to visitors and requires owner approval before merge.
- **Overlap with open PR #243**: both touch `place-card.tsx` and
  `places/[slug].tsx`.
- **Accessibility**: nested `<Pressable>` inside `<Link>` or `aria-selected` on
  `role="button"` would fail `a11y:app`. Avoided by sibling structure and
  `aria-pressed`.
- **WCAG 2.5.3 Label-in-Name**: pill button `accessibilityLabel` starts with
  the exact visible label in all 6 locales.
- **Static export hydration**: initial render uses `[]` so exported HTML keeps
  all place links and matches initial client render.

## Tests that prove it

- `apps/app/src/lib/favorites.test.ts`
- `apps/app/src/components/favorites.dom.test.tsx`
- Existing suites: `places-journey.dom.test.tsx`, `place-page.dom.test.tsx`,
  `widget-hosts/places.dom.test.tsx`, `privacy-page.dom.test.tsx`,
  `places-widget-nav.dom.test.tsx`
- CI gates: `s1`, `credentials`, `widgets-cotijuba-web`, `a11y-storybook`,
  `a11y-app` (when Chromium is available).
