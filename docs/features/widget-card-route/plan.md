# Plan: Validate widget card routes against declared routes

- **Files that change:**
  - `packages/widget-sdk/src/definition.test.ts` (add regression tests for card
    route validation and `WidgetManifest.pick` compatibility)
  - `packages/widget-sdk/src/definition.ts` (add `.superRefine` card-route
    check and preserve `WidgetManifest.pick` via the unrefined base schema)
  - `docs/features/widget-card-route/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/widget-card-route/runs.txt`
- **Order of work:** (failing tests first — D-15)
  1. Add the docs and failing tests to `packages/widget-sdk/src/definition.test.ts`.
  2. Run `pnpm exec vitest run packages/widget-sdk/src/definition.test.ts` and
     capture the verbatim RED output.
  3. Commit the tests and feature docs first (`test(widget-sdk): ... (red)`).
  4. Implement the card-route check and `WidgetManifest.pick` delegation in
     `packages/widget-sdk/src/definition.ts` without modifying the reproducing
     tests.
  5. Re-run `pnpm exec vitest run packages/widget-sdk/src/definition.test.ts`
     and capture the verbatim GREEN output.
  6. Run `VITEST_MAX_WORKERS=2 ./scripts/check.sh` and confirm it ends with
     bare `check: OK`.
  7. Save verbatim RED, GREEN, and `check.sh` excerpts to
     `docs/evidence/2026-12/widget-card-route/runs.txt` and commit fix +
     evidence.
- **Tests that prove it:**
  - `defineWidget` rejects a card route `/widgets/plces` when only
    `/widgets/places` is declared, throwing `ZodError` with issue path
    `["cards", 0, "route"]` and message naming `/widgets/plces` (also tested
    via `WidgetManifest.safeParse`).
  - A card whose `route` matches one of multiple `routes[].pattern` entries is
    accepted by both `defineWidget` and `WidgetManifest.safeParse`.
  - When multiple cards exist and the second card is invalid, validation fails
    with issue path `["cards", 1, "route"]` and message naming that route.
  - A manifest with `cards: []` is accepted.
  - `WidgetManifest.pick({})` and `WidgetManifest.pick({ id: true })` continue
    to work.
- **Risks and the riskiest step:** In Zod v4, attaching `.superRefine(...)` to
  a `z.object(...)` populates `def.checks`, which makes Zod's built-in
  `.pick()` throw at runtime. Binding `WidgetManifest.pick` to the unrefined
  base object schema keeps every `WidgetManifest.pick(...)` caller working
  without monkey-patching unrelated methods or changing package dependencies.
  Other object-schema derivation helpers (`.omit()`, `.extend()`, `.partial()`)
  have no callers in this repository and retain Zod v4's default behavior on
  refined object schemas.
- **Rejected options:**
  - Validating only inside `defineWidget` and leaving `WidgetManifest`
    unrefined: leaves direct `WidgetManifest.parse` / `safeParse` callers
    without the check.
  - Replacing `WidgetManifest.pick({})` in all six widget packages with
    `z.object({})`: violates the constraint that widget packages do not depend
    on `zod` directly and unnecessarily widens the diff beyond #191.
  - Wrapping with `.transform()` / `.pipe()`: loses `.shape` and `.pick`,
    breaking `tools/assert-exclusion.mjs`, `tools/compose/compose.mjs`, and all
    six widget manifests.
- **Implementation notes:**
  - In `packages/widget-sdk/src/definition.test.ts`, the positive test
    `accepts a card whose route matches one of the manifest route patterns`
    needed optional chaining (`cards[0]?.route`) to satisfy
    `noUncheckedIndexedAccess` (TS2532). Neither reproducing red test was
    modified after commit `919b2c0`.
  - Under concurrent host load (`load average ~11-12`), the full
    `VITEST_MAX_WORKERS=2 ./scripts/check.sh` run passed all docs/format/lint/
    typecheck/i18n/brand-colors/quarantine gates and 282/283 test files
    (4762/4763 tests); the single timeout was
    `tools/launch/cloudflare.test.ts` (`TestTimeoutError: Test timed out in
    180000ms.`), which passed 7/7 in isolation (`159935ms` for the longest
    test). GitHub Actions CI provides the uncontended full-suite check.
