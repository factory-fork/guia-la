# Plan: Blank translation fallback

- **Files that change:**
  - `apps/api/test/locale.test.ts` (new reproducing unit tests, committed red first)
  - `apps/api/src/locale.ts` (import `isBlank` from `@guia-la/core`; check `isBlank(text)` in `fieldOf`)
  - `docs/features/blank-translation-fallback/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/blank-translation-fallback/runs.txt`
- **Order of work:** (failing tests first — D-15)
  1. Write feature docs and `apps/api/test/locale.test.ts`.
  2. Run `pnpm exec vitest run apps/api/test/locale.test.ts` and capture verbatim RED output.
  3. Commit the failing test and docs first.
  4. Update `fieldOf` in `apps/api/src/locale.ts` to use `isBlank(text)` without editing the test.
  5. Re-run `pnpm exec vitest run apps/api/test/locale.test.ts` and capture verbatim GREEN output.
  6. Run `VITEST_MAX_WORKERS=2 ./scripts/check.sh` and capture verbatim summary ending in `check: OK`.
  7. Save evidence to `docs/evidence/2026-12/blank-translation-fallback/runs.txt` and commit fix + evidence.
- **Tests that prove it:**
  - `apps/api/test/locale.test.ts`:
    - Blank requested translation (`"  "`) falls back to `pt-BR` `"Praia"` with `fallback: true`, `machineTranslated: false`.
    - Blank default locale (`"   "`) returns `null` when requested locale is also blank.
    - Non-blank text with surrounding spaces (`"  Beach  "`) is returned unchanged with `fallback: false`.
    - Unicode blank / ignorable characters (`"\u00a0\u200b\u2800"`) fall back to the default locale.
- **Risks and the riskiest step:**
  - `contentEntrySchema` in `packages/core/src/domain.ts` still uses `z.string().min(1)`, so `hasDefaultEntry` can pass a blank default-locale entry before `localize` drops it in `places.ts` / `services.ts` (`if (!name || !summary) return null;`). That could affect pagination counts before filtering if a blank default entry ever reached storage. Out of scope for #190; admin publish routes already reject blank text via `isBlank`.
  - Riskiest step: none beyond standard regression verification; existing `public-reads.test.ts` and `services-route.test.ts` cover live route localization.
- **Rejected options:**
  - Using `text.trim().length === 0`: misses Unicode default-ignorable characters and U+2800 that `isBlank` handles.
  - Trimming returned `value`: explicitly violates issue #190 ("spaces around it included").
