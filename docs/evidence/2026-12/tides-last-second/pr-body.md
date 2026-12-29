## Summary

Fix #257: `tideRows()` now ends each month's tide table at 23:59:59.999 local time (next local midnight minus 1 ms) instead of 23:59:59.000, so the API no longer answers "stale" during the last 999 ms of a month. Local midnight itself still belongs to the next month's table. Closes #257.

## Phase-task

tides-last-second (issue #257).

## Commands run

- `NO_COLOR=1 pnpm exec vitest run --project tools tools/launch/tide-table.test.ts --reporter=verbose` (red) — "Tests  1 failed | 10 passed (11)"
- `NO_COLOR=1 pnpm exec vitest run --project tools tools/launch/tide-table.test.ts --reporter=verbose` (green) — "Tests  11 passed (11)"
- `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh` — "check: OK"

## Artifacts

- kind: report — `docs/evidence/2026-12/tides-last-second/runs.txt`

Test report: <link to the `test-report-<sha>` artifact of this PR's CI run>

## Risks

- No published file or migration has to be remade. Databases already loaded keep the old month ends until the owner's next launch: `contentSql` (`tools/launch/content-sql.ts:136` and `:187`) deletes and reinserts the tide rows. Nobody ran that here.
- `series.validUntil` in the API answer now ends in `.999Z` instead of `.000Z`.
- The widget (`packages/widgets/tides/src/view.ts`, `toTidesView`) counts the end instant itself as expired, so it still shows unavailable for the last 1 ms of a month. Left alone because #256 changes that package.
- `fixture-provider.ts` has the same `- 1000` for made-up ingest data; outside #257.

## Docs updated

- `docs/features/tides-last-second/{intent.md,spec.md,plan.md}`
- `docs/evidence/2026-12/tides-last-second/runs.txt`

## Next unblocked

none

## Review tier

- [ ] Non-hard (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT` merge; governance files need owner approval, or merge under D-24 when every AGENTS.md condition holds and its stop list is untouched
- [x] Hard PR: full cycle
