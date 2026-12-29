# Plan: Reject duplicate category ids in destination fixtures

- **Files that change:**
  - `packages/fixtures/src/loader.test.ts` — add reproducing unit test next to
    duplicate slug and place id tests (committed red first).
  - `packages/core/src/fixture-loader.ts` — check for duplicate category ids
    while building `categoryIds` in `parseDestinationDataset`.
  - `docs/features/duplicate-category-fixture/{intent.md,spec.md,plan.md}` —
    D-15 feature docs.
  - `docs/evidence/2026-12/duplicate-category-fixture/runs.txt` — verbatim RED,
    GREEN, and `./scripts/check.sh` excerpts.
- **Order of work:** (failing tests first — D-15)
  1. Add duplicate category id unit test in `packages/fixtures/src/loader.test.ts`.
  2. Run `NO_COLOR=1 pnpm exec vitest run packages/fixtures/src/loader.test.ts`
     and capture verbatim RED output.
  3. Commit the failing test alone (red commit).
  4. Implement the duplicate check in `packages/core/src/fixture-loader.ts` and
     add D-15 feature docs.
  5. Re-run `NO_COLOR=1 pnpm exec vitest run packages/fixtures/src/loader.test.ts`
     and capture verbatim GREEN output.
  6. Run `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh` until bare
     `check: OK`.
  7. Save verbatim excerpts to
     `docs/evidence/2026-12/duplicate-category-fixture/runs.txt` and commit fix,
     docs, and evidence.
- **Tests that prove it:**
  - `packages/fixtures/src/loader.test.ts`:
    `parseDestinationDataset (malformed data never throws) > rejects duplicate category ids within one destination`
  - Existing `loadDestination` tests across all registry destinations confirm no
    current fixture set has duplicate category ids.
- **Risks and the riskiest step:**
  - Low code risk: minimal single-loop guard matching existing duplicate checks.
  - Risk if any existing fixture set secretly carried a duplicate category id;
    mitigated by running full `./scripts/check.sh`.
  - Issue #186 carries the `factory:skeleton` label (noted in PR Summary and
    Risks so the owner can decide whether to reserve it for SK-01).
- **Rejected options:**
  - Adding a Zod `.superRefine` on `categories` alone: would not have
    `destination.id` in scope for the sibling-matching error format
    `duplicate category id "${category.id}" in destination ${destination.id}`.
  - Checking duplicates inside `createFixtureLoader`: would miss direct callers
    of `parseDestinationDataset`.
