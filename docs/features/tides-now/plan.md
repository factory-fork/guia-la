# Plan: tides-now

- **Files that change:**
  - `docs/features/tides-now/{intent.md,spec.md,plan.md}`
  - `packages/widgets/tides/src/screen.test.tsx` (red first: placement, direction, null turn, null now, another day, exact minute, time zone, moving, six locales)
  - `packages/widgets/tides/src/view.ts`
  - `packages/widgets/tides/src/tides-panel.tsx`
  - `packages/widgets/tides/src/manifest.ts`, `packages/widgets/tides/locales/*.json`
  - `docs/evidence/2026-12/tides-now/runs.txt`
  - `packages/widgets/tides/README.md`
  - `docs/human-todo.md` (the owner's answer on the visual job, not part of the feature)
- **Order of work (D-15):**
  1. Write the three feature docs.
  2. Add the failing tests and commit them with the docs (red commit, `test(tides): ... (red)`).
  3. Run `VITEST_MAX_WORKERS=2 pnpm exec vitest run packages/widgets/tides` and keep the red output.
  4. Add `formatClock`, the `NowLine` item and the three keys in the manifest and six locales. Do not edit the committed tests.
  5. Run the same tests green, `pnpm i18n:check`, `pnpm typecheck` and eslint on the changed files.
  6. Append the real red and green runs to `docs/evidence/2026-12/tides-now/runs.txt`, commit (second commit), and confirm the worktree is clean.
- **Tests that prove it:**
  - `screen.test.tsx`: before the first tide, between two tides (rising and falling), after the last with and without a next-day tide, on a day that ends low and one that ends high (and the next-day turn wins over the last tide's opposite), a null turn shows only "Now", a null now or the table of another day draws no line, midnight reads 00:00, the exact minute of a tide puts the line after it, the destination's zone wins over the phone's, and a new now moves the line. All six catalogs carry the three keys.
- **Risks and the riskiest step:**
  - Direction at the boundary: a tide exactly at now is not ahead, so the line follows it; the next-tide band still highlights it. The test pins the line's place and direction; the band's rule is unchanged code.
  - The time zone: formatting `now` with `Intl` in `view.timezone` (not the device's) and with `h23` so midnight is 00:00, not 24:00.
  - Long labels: the item wraps instead of clipping, and the rule is not fixed-width.
- **Rejected options:**
  - A height or an interpolated water level at now: the table does not carry it.
  - A curve or a marker on the curve: out of scope, and the curve view is unchanged.
  - A local timer: the host's `now` already ticks.
