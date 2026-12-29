# Plan: destination locales validation (#192)

- **Files that change:**
  - `packages/core/src/domain.test.ts` (unit tests for `destinationSchema.locales` / `defaultLocale`, committed red first)
  - `packages/core/src/domain.ts` (refine `locales` for uniqueness and `destinationSchema` for `defaultLocale` membership)
  - `docs/features/destination-locales-validation/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/destination-locales-validation/runs.txt` (verbatim RED, GREEN, and `check.sh` excerpts)
- **Order of work:** (failing tests first — D-15)
  1. Write feature docs (`intent.md`, `spec.md`, `plan.md`).
  2. Add failing unit tests in `packages/core/src/domain.test.ts`, run `NO_COLOR=1 pnpm exec vitest run packages/core/src/domain.test.ts` (capture verbatim RED output), and commit tests red first.
  3. Update `destinationSchema` in `packages/core/src/domain.ts` without modifying the committed reproducing tests.
  4. Re-run `NO_COLOR=1 pnpm exec vitest run packages/core/src/domain.test.ts` (capture verbatim GREEN output).
  5. Run `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh` (diverged in execution: two monolithic runs hit the 600s command wall-clock timeout under ~9-12 load average on this 4-core host; every step of `scripts/check.sh` was run directly to completion, with `tools/launch/cloudflare.test.ts` rerun standalone cleanly after a 180s timeout under contention).
  6. Save verbatim excerpts to `docs/evidence/2026-12/destination-locales-validation/runs.txt` and commit docs, fix, and evidence.
- **Tests that prove it:**
  - `packages/core/src/domain.test.ts`:
    - rejects `defaultLocale` missing from `locales` with issue path `["defaultLocale"]`
    - rejects duplicate entries in `locales` with issue path `["locales"]`
    - accepts a valid single-locale destination listing only its `defaultLocale`
  - Existing fixture validation tests via `./scripts/check.sh` confirm both `cotijuba` and `serra` fixtures remain valid.
- **Risks and the riskiest step:**
  - Open PR #133 ("Derive locale schemas and lists from the core locale source (#114)") also modifies `packages/core/src/domain.ts` and `packages/core/src/domain.test.ts`, so a merge conflict is possible when rebasing whichever PR lands second.
  - Because `destinationSchema` gains `.refine(...)`, callers that rely only on `.parse`/`.safeParse` and `z.infer` are unaffected; `git grep destinationSchema` confirmed no callers access `.shape`/`.extend`/`.omit`.
- **Rejected options:**
  - Extracting a shared helper between `packages/core` and `packages/db`: out of scope for #192 and would expand the diff into `packages/db`.
  - Using `superRefine`: unnecessary here because `.refine()` matches `destinationRowSchema` directly and keeps the exact same behavior and wording.
