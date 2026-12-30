# Intent: tides-last-second

- **Problem:** `tideRows` (`tools/launch/tide-table.ts`, line 90) sets `validUntil` to the start of the next month minus 1000 ms, so each month's row ends at 23:59:59.000 local time (`America/Belem`). `resolveTideDay` (`apps/api/src/tides.ts`) only accepts a row whose `validUntil` is at or after the requested instant, so the last 999 ms of every month answer "stale" (issue #257).
- **Outcome:** Each month's tide row is valid through 23:59:59.999 local time, the last millisecond before the next local midnight is still answered by that month, and local midnight itself is answered by the next month's row. December's row ends at the same last millisecond; since there is no 2028 table, 2028-01-01T00:00:00-03:00 stays stale.
- **Affected users and systems:** Visitors asking for tides in the last second of a month (API answers read from `tide_observations`), and the launch loader that inserts those rows (`tools/launch/tide-table.ts`, via `tools/launch/content-sql.ts`). No published file or migration needs remaking: databases already loaded keep the old month ends until the owner's next launch, which deletes and reinserts the tide rows (`contentSql`, `tools/launch/content-sql.ts:136` and `:187`).
- **Constraints:**
  - Do not change `apps/api/src/tides.ts`; the existing API test requiring an expired `valid_until` to be stale stays intact.
  - Do not subtract 0: midnight belongs to the next month.
  - Keep the "- 1000" coverage rule in `apps/api/src/tides.ts` and `packages/db/src/repository.ts`; an end at .999 satisfies it.
  - Leave `packages/widgets/tides`, `apps/app` and `apps/api/src/ingest/fixture-provider.ts` alone; no migration or dependency change, and nothing run against a real service.
  - The widget (`packages/widgets/tides/src/view.ts`, `toTidesView`) counts the end instant itself as expired, so it still shows unavailable for the last 1 ms of a month; left alone because #256 changes that package.
- **Open questions:** None. `fixture-provider.ts` has the same "- 1000" for made-up ingest data, which is outside #257.
