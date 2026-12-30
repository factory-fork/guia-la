# Plan: tides-last-second

- **Files that change:**
  - `docs/features/tides-last-second/{intent.md,spec.md,plan.md}`
  - `tools/launch/tide-table.test.ts` (red test first)
  - `tools/launch/tide-table.ts` (fix and `TideRow.validUntil` comment)
  - `docs/evidence/2026-12/tides-last-second/runs.txt`
- **Order of work:** (failing tests first — D-15)
  1. Write `intent.md`, `spec.md`, and `plan.md`.
  2. Add the failing test in `tools/launch/tide-table.test.ts`, inside "the Navy's table for Ilha do Mosqueiro, 2027", beside "answers on the first and the last second of the year". It uses the existing `on(at)` helper and `series` read through the real schema and API parsing.
  3. Run `pnpm exec vitest run --project tools tools/launch/tide-table.test.ts`, keep the red output, and commit tests and docs first.
  4. Change `- 1000` to `- 1` in `tideRows` and update the `TideRow.validUntil` comment. Do not edit the committed test.
  5. Re-run the test command (green output) and `./scripts/check.sh`.
  6. Save the red run, green run and `check.sh` excerpts in `docs/evidence/2026-12/tides-last-second/runs.txt`.
- **Tests that prove it:**
  - `tools/launch/tide-table.test.ts`: asserts `2027-02-01T02:59:59.001Z`, `.500Z` and `.999Z` are available with local date `2027-01-31` and January's series, while `2027-02-01T03:00:00.000Z` is available with local date `2027-02-01` and February's series. In a loop over all 12 months of 2027 it asserts the final second's .001, .500 and .999 ms are answered by that month's series on that month's last local date; the existing year-end test keeps `2028-01-01T00:00:00-03:00` stale.
- **Risks and the riskiest step:**
  - Off-by-one at the month boundary: subtracting 1 ms keeps 23:59:59.999 in the current month and leaves 00:00:00.000 to the next month. Subtracting 0 would wrongly include midnight in the previous month; subtracting more than 1 leaves a gap.
  - Databases already loaded keep the old row ends (`valid_until` ending at .000) until the owner's next launch, when `contentSql` deletes and reinserts the tide rows (`tools/launch/content-sql.ts:136` and `:187`). No published file or migration has to be remade, and nothing was run against a real service.
  - `series.valid_until` in the API answer now ends in `.999Z` instead of `.000Z`. The widget (`packages/widgets/tides/src/view.ts`, `toTidesView`) considers the end instant expired, so it still shows unavailable for the last 1 ms of a month; left untouched because #256 changes that package.
  - `apps/api/src/ingest/fixture-provider.ts` has the same `- 1000` for made-up ingest data; outside #257.
- **Rejected options:**
  - Subtracting 0: would make January's row include midnight, which belongs to February.
  - Changing `resolveTideDay` or the `- 1000` coverage rule in `apps/api/src/tides.ts` / `packages/db/src/repository.ts`: unnecessary, and the API test "a covering series whose valid_until is already before the instant is stale" requires the current expiry check.
  - Touching `packages/widgets/tides`, `apps/app` or `fixture-provider.ts`: out of scope (#256 and #257 boundaries).
