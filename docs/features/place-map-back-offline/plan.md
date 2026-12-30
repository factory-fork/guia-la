# Plan: map back-to-place link and place offline note

## Order of work

1. **Red (docs + failing tests committed first):**
   - `docs/features/place-map-back-offline/{intent.md,spec.md,plan.md}`.
   - `apps/app/src/widget-hosts/places.dom.test.tsx`: assert `map-back-to-place`
     link appears in `header` with href `/${locale}/places/${slug}` and
     localized label when `?place=` matches a loaded place (in `en` and `nl`),
     stays rendered even when `?kind=` hides the pin, and is absent when
     `?place=` is missing or unknown.
   - `apps/app/src/components/place-page.dom.test.tsx`: add configurable
     `harness.online` to the `@/lib/net` mock and assert `place-offline-note`
     is hidden when online, rendered with `role="note"` and the offline
     capabilities message when offline, and contains no unresolved catalog key
     or placeholder in any of the 6 locales while offline.
   - Run targeted vitest (`VITEST_MAX_WORKERS=1`) and capture verbatim RED
     output.
2. **Green (implementation):**
   - Add `places.backToPlace` and `places.offlineNote` to all 6 locale JSONs
     (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`).
   - Create `apps/app/src/components/map-back-link.tsx`.
   - Update `apps/app/src/widget-hosts/places.tsx` minimally to resolve
     `focusedPlace` from `places` and render `<MapBackLink />` right under
     `<PlacesTop />` in `header`.
   - Update `apps/app/src/app/[locale]/places/[slug].tsx` to render
     `testID="place-offline-note"` when `state.offline` is true.
   - Never edit or weaken the reproducing tests.
3. **Verify & evidence:**
   - `pnpm compose --profile cotijuba-web && VITEST_MAX_WORKERS=1 pnpm exec vitest run apps/app/src/components/place-page.dom.test.tsx apps/app/src/widget-hosts/places.dom.test.tsx apps/app/src/components/places-journey.dom.test.tsx`
   - `pnpm i18n:check`
   - `pnpm typecheck`
   - `pnpm exec eslint <changed files>` & `pnpm exec prettier --check <changed files>`
   - `CHECK_DOCS_ONLY=1 ./scripts/check.sh`
   - Record verbatim RED/GREEN and verification outputs in
     `docs/evidence/2026-12/place-map-back-offline/runs.txt`.
4. **Review fixes (PR #261 round 1):**
   - Red tests (`8cbb108`): assert `trilha-do-farol-velho` offline note omits
     `"drawn map"` when no drawn map is shown, and assert `praia-do-vento-leste`
     in `en` shows `ShowingOriginalBadge` beside `MapBackLink`.
   - Green: split `places.offlineNote` (no drawn map) / `places.offlineNoteWithMap`
     (with drawn map) across all 6 locales conditioned on `hasDrawnMap`, and
     pass `<ShowingOriginalBadge locale={focusedContent.locale} />` via
     `MapBackLink`'s optional `badge` prop when `focusedContent.isFallback`.

5. **Review fixes (PR #261 round 2):**
   - Red tests (`e9ab809e`): a shared map link (`?place=`) opens without a page
     error in a real browser and leads back to its place
     (`apps/app/e2e/map.spec.ts`), and the exported page holds no back link.
   - Green: read `?place=` through `useAskedPlace()`, which waits for the page
     to be open.
   - Merged #264 first: both change the map's header.

## Files that change

- `apps/app/src/hooks/use-kind.ts`
- `apps/app/e2e/map.spec.ts`
- `docs/features/place-map-back-offline/{intent.md,spec.md,plan.md}`
- `docs/evidence/2026-12/place-map-back-offline/runs.txt`
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`
- `apps/app/src/components/map-back-link.tsx`
- `apps/app/src/widget-hosts/places.tsx`
- `apps/app/src/app/[locale]/places/[slug].tsx`
- `apps/app/src/components/place-page.dom.test.tsx`
- `apps/app/src/widget-hosts/places.dom.test.tsx`

## Risks

- Passing an array `style` to `<Pressable>` inside `<Link asChild>` throws in
  browsers; use a wrapper `<View>` for outer padding and
  `StyleSheet.flatten(linkTargetStyle(tokens))` for the link style object.
- Adding a second `role="status"` region on the place page would duplicate
  `<OfflineHint />`; use `role="note"` for `place-offline-note`.
- `places.tsx` is kept minimal so merging alongside #221 stays clean.
- Raw color literals or missing locale keys would fail repo checks; use only
  `useTheme().tokens` and add identical keys/placeholders to all 6 locales.
- Full `./scripts/check.sh` is intentionally not run in this worker per task
  instructions; targeted vitest, `i18n:check`, `typecheck`, `eslint`,
  `prettier --check`, and `CHECK_DOCS_ONLY=1 ./scripts/check.sh` are run and
  documented verbatim.
