# Plan: place photo gallery captions and lightbox

## Order of work

1. **Red (docs + failing tests committed first):**
   - `docs/features/photo-gallery-lightbox/{intent.md,spec.md,plan.md}`
   - `packages/core/src/domain.test.ts` — optional `caption` validation (accept
     valid localized record, reject empty record or whitespace-only entry).
   - `packages/contracts/src/checked-content.test.ts` — `parseCheckedContent`
     accepts `caption` with `defaultLocale` and rejects `caption` missing
     `defaultLocale`.
   - `apps/app/src/components/place-photos.dom.test.tsx` — keep all 4 existing
     tests unchanged; add failing tests for localized `caption` (card + fallback
     + omitted), on-demand lightbox open/close (no lightbox `<img>` before open,
     dialog ARIA attributes, `MIN_HIT_TARGET` controls, credit/license/`sourceUrl`,
     step next/prev, keyboard `ArrowRight`/`ArrowLeft`/`Escape`, focus return),
     `offline` note, and `prefers-reduced-motion` (including live `change` event).
   - Capture verbatim RED output.
2. **Green (implementation, without editing reproducing tests):**
   - `packages/core/src/domain.ts` — extract local `photoLocaleTextSchema` and
     add optional `caption` field to `placePhotoSchema`. Keep
     `MAX_PLACE_PHOTOS = 2`.
   - `packages/contracts/src/checked-content.ts` — validate `photo.caption` for
     `defaultLocale` when present.
   - `apps/app/src/hooks/use-reduced-motion.ts` — SSR-safe web/native hook.
   - `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json` — add
     `places.photoOpen`, `places.photoDialog`, `places.photoClose`,
     `places.photoPrev`, `places.photoNext`, and `places.photoOfflineNote`.
   - `apps/app/src/components/place-photos.tsx` — caption rendering, trigger
     button, conditional `Modal` lightbox, keyboard & focus management, offline
     note, and reduced-motion wiring.
   - `apps/app/src/app/[locale]/places/[slug].tsx` — pass
     `offline={state.offline}` to `PlacePhotos`.
3. **Verify:**
   - `pnpm compose --profile cotijuba-web && VITEST_MAX_WORKERS=1 pnpm exec vitest run packages/core/src/domain.test.ts packages/contracts/ apps/app/src/components/place-photos.dom.test.tsx apps/app/src/components/place-page.dom.test.tsx`
   - `pnpm i18n:check`
   - `pnpm typecheck`
   - `pnpm exec eslint <changed files>` & `pnpm exec prettier --check <changed files>`
   - `CHECK_DOCS_ONLY=1 ./scripts/check.sh`
   - Save verbatim RED, GREEN, and check excerpts to
     `docs/evidence/2026-12/photo-gallery-lightbox/runs.txt`.

## Files that change

- `docs/features/photo-gallery-lightbox/{intent.md,spec.md,plan.md}`
- `docs/evidence/2026-12/photo-gallery-lightbox/runs.txt`
- `packages/core/src/domain.ts`
- `packages/core/src/domain.test.ts`
- `packages/contracts/src/checked-content.ts`
- `packages/contracts/src/checked-content.test.ts`
- `apps/app/src/hooks/use-reduced-motion.ts`
- `apps/app/src/components/place-photos.tsx`
- `apps/app/src/components/place-photos.dom.test.tsx`
- `apps/app/src/app/[locale]/places/[slug].tsx`
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`

## Risks

- `MAX_PLACE_PHOTOS = 2` remains unchanged pending owner decision in #223.
- `react-native-web`'s `Modal` portals to `document.body` and defers `onShow` /
  unmount when `animationType="fade"`; mounting `Modal` conditionally only while
  open guarantees the lightbox `<img>` is absent when closed and cleans up
  synchronously.
- Nesting the credit `sourceUrl` `<Link>` inside the lightbox trigger
  `<Pressable>` would produce invalid nested interactive HTML; keep the credit
  pill as a sibling outside the trigger.
- Do not introduce raw color literals outside `packages/ui/src/theme/`; use
  `colors.bar` / `colors.onBar` for the lightbox backdrop and text.
- Full `./scripts/check.sh` is intentionally skipped in this constrained run per
  orchestrator instructions; targeted checks, i18n, typecheck, eslint, prettier,
  and docs checks are run instead.
