# Plan: tides-next

- **Files that change:**
  - `docs/features/tides-next/{intent.md,spec.md,plan.md}`
  - `apps/api/test/tides.test.ts` (red tests first)
  - `apps/api/test/tides-route.test.ts` (red tests first)
  - `packages/contracts/src/tides.test.ts` (new red test)
  - `packages/widgets/tides/src/fixtures.ts` (test fixture with `next_day_tide`)
  - `packages/widgets/tides/src/view.test.ts` (red test first)
  - `packages/widgets/tides/src/screen.test.tsx` (red tests first; existing band expectation updated for the station line)
  - `apps/api/src/tides.ts`, `apps/api/src/routes/v1/tides.ts`
  - `packages/contracts/src/tides.ts`, `packages/contracts/openapi.json` (regenerated)
  - `packages/widgets/tides/src/view.ts`, `packages/widgets/tides/src/tides-panel.tsx`
  - `packages/widgets/tides/src/manifest.ts`, `packages/widgets/tides/locales/*.json`
  - `docs/evidence/2026-12/tides-next/runs.txt`
- **Order of work (D-15):**
  1. Write the three feature docs.
  2. Add failing tests in API, route, contract, view and panel test files, and commit them with the docs (red commit).
  3. Run `PATH=/home/luandro/.nvm/versions/node/v24.24.0/bin:$PATH pnpm exec vitest run <test files> --maxWorkers=2`, keep the red output.
  4. Implement the optional `next_day_tide` field end to end, the view field, the panel tomorrow fallback and station line, and the six locale strings plus manifest key. Do not edit the committed tests.
  5. Run the same test files green, run `pnpm api:generate` for the OpenAPI snapshot and generated client, and run `./scripts/check.sh` (or the needed subset) as feasible.
  6. Save the real red and green runs in `docs/evidence/2026-12/tides-next/runs.txt`, commit the change with it (second commit), and confirm the worktree is clean.
- **Tests that prove it:**
  - `apps/api/test/tides.test.ts`: published table returns `nextDayTide` for the first point of the next local day with its turn; last covered day has none even when points exist for the next day.
  - `apps/api/test/tides-route.test.ts`: route serializes `next_day_tide` with destination local time, and omits it on the last covered day.
  - `packages/contracts/src/tides.test.ts`: `tideDataSchema` parses both a table answer without `next_day_tide` (old saved answer) and one with it.
  - `packages/widgets/tides/src/view.test.ts`: `toTidesView` carries `nextDayTide` from the payload and keeps validUntil expiry.
  - `packages/widgets/tides/src/screen.test.tsx`: after the last tide with a next-day tide the band shows tomorrow's heading, time, height, countdown and station; the normal band also shows the station next to the time.
- **Risks and the riskiest step:**
  - Month/year ends: reusing the `validFrom`/`validUntil` coverage rule (with the `- 1000 ms` second precision) is what keeps the next-day tide from leaking past the table's window.
  - DST/skipped days: compute the next local day's bounds with the existing `startOfLocalDay`/`endOfLocalDay` on the current day end, not a 24 h guess.
  - Regenerating `openapi.json` must not change unrelated generated surfaces; check the diff.
- **Rejected options:**
  - Computing tomorrow on the device: forbidden; the server sends instants and local times.
  - A separate endpoint/query for tomorrow's tide: out of scope and costs a second request.
  - Replacing the station note below the list: the requirement says the note stays; the band gets a short station line.
