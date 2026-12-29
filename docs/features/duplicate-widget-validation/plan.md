# Plan: Duplicate widget validation

- **Files that change:**
  - `packages/widget-sdk/src/destination.test.ts` (add reproducing unit tests)
  - `packages/widget-sdk/src/destination.ts` (add `seenWidgets` duplicate check)
  - `docs/features/duplicate-widget-validation/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/duplicate-widget-validation/runs.txt`
- **Order of work:** (failing tests first — D-15)
  1. Write feature docs and add the 4 unit tests to
     `packages/widget-sdk/src/destination.test.ts`. Run Vitest on that file,
     confirm the 3 duplicate-widget cases fail for the expected reasons (red),
     and commit the docs and tests first.
  2. Add the `seenWidgets` `Set<string>` check in
     `packages/widget-sdk/src/destination.ts` immediately after the unknown
     widget check and before route/capability checks. Do not modify the
     committed reproducing tests.
  3. Re-run Vitest on `packages/widget-sdk/src/destination.test.ts` (green),
     then run `VITEST_MAX_WORKERS=2 ./scripts/check.sh` until bare `check: OK`.
  4. Record verbatim red, green, and `check.sh` outputs in
     `docs/evidence/2026-12/duplicate-widget-validation/runs.txt` and commit
     the implementation with evidence.
- **Tests that prove it:**
  - `places` (with route `/places`) listed twice -> throws
    `Destination cotijuba lists widget places twice`.
  - `guides` (with `routes: []`) listed twice -> throws
    `Destination cotijuba lists widget guides twice`.
  - `guides` (with `routes: []`) listed twice with `context.destinationFile` ->
    throws `destinations/cotijuba/destination.ts lists widget guides twice`.
  - Two distinct widgets sharing `/places` -> still throws
    `Destination cotijuba has duplicate route /places`.
- **Risks and the riskiest step:**
  - Open PR #132 also edits `packages/widget-sdk/src/destination.test.ts`
    (minor overlap, expected to merge or rebase cleanly).
  - Keeping the error message consistent with existing `validateDestination`
    errors (`${source} ...`).
- **Rejected options:**
  - Checking duplicates inside the route loop: misses widgets with no routes.
  - Deduplicating silently with `new Set(destination.widgets)`: hides
    configuration bugs instead of failing fast.
