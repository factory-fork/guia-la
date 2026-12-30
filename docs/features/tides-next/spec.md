# Spec: tides-next

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. `resolveTideDay` for an available published table (`table !== null`) also returns `nextDayTide` when the same series covers the next local calendar day (`validFrom <= next day start` and `validUntil >= next day end - 1000 ms`) and has a point on that next local date. The field is the first such point, ascending by instant, with its `turn` read against the whole table. It is absent when the table does not cover the next day, when there is no point on it, or for a series that is not a published table.
  2. On the last covered day (e.g. 30 April for an April row, or 31 December for the 2027 table) `nextDayTide` is absent even if the table has no/another day's points.
  3. The tide API writes that point as the optional field `next_day_tide` on an available table answer, with `at` (ISO UTC), `local_time` (destination's wall time), `height_m` and optional `turn`, only when the request asks with `details=1`. Without it the answer is byte for byte the previous release's. Other answers carry no `next_day_tide`.
  4. The contract's available branch accepts `next_day_tide` as an optional `tidePointSchema`, and still parses a table answer without it.
  5. `toTidesView` maps `next_day_tide` to `nextDayTide` on the table view (same shape as `TableTide`), or `null` when absent. It does no date arithmetic on the device clock and keeps the existing expiry rule.
  6. The next-tide band, when there is no tide left today and the table view has `nextDayTide`, shows the tomorrow heading, the tide's destination time, its height and a countdown to its instant. When that tide's turn is not null, the countdown line starts with the existing high or low string; when the turn is null the line is unchanged. It still uses the API's `now`; nothing is shown past the answer's validity.
  7. The band shows the station line `widgets.tides.tableStation` (`Times for {{station}}`) with the table's station, next to the time. The note below the list stays.
  8. New string `widgets.tides.next.tomorrow` exists in `en`, `pt-BR`, `es`, `fr`, `nl`, `de`, is declared in the widget manifest, and no other string is added.
  9. The tides operation declares the optional query `details` (`1` only, as the boat route does: any other value is a 400), and the app's `readTides` asks with `details=1`. When the API refuses the key (an open tab or installed app newer than the API after a rollback) or gives no answer at all (the previous offline worker only saved the address without it), `readTides` asks once more without it and returns that answer whole, a failure included: it never throws where it did not throw before. Any other error is not asked again.
  10. The service worker keeps the address with `details=1` as its own cache entry, so an older page never reads the new body, and offline a detailed request falls back to the answer saved under the address without it (as for boat routes). When both addresses are saved, a detailed request opens the one with the later `meta.generated_at`, so an answer saved last by an old tab or by the previous worker is not hidden. Boat price handling is unchanged, and tide answers keep their Cache-Control handling.
- **Design:**
  - `apps/api/src/tides.ts`: extend the available `TideDay` with `nextDayTide?: TurnPoint`; compute from `newest.points` using `addDays`, `startOfLocalDay`, `endOfLocalDay`, `localParts`, and `turnOf` only when `table !== null` and the series covers the next local day.
  - `packages/contracts/src/tides.ts`: add the optional `details` query and `next_day_tide: tidePointSchema.optional()` to the available object.
  - `apps/api/src/routes/v1/tides.ts`: serialize `answer.nextDayTide` only when the request asks with `details=1`.
  - `apps/app/src/data/api.ts`: `readTides` asks with `details: "1"`, and once more without it when the key is refused or there is no answer, returning the second answer as it is.
  - `tools/offline/sw.js`: the query is its own cache entry, and a detailed tide request falls back to the saved address without it; the boats' price rules stay as they are.
  - `packages/widgets/tides/src/view.ts`: add `nextDayTide: TableTide | null` to the table view.
  - `packages/widgets/tides/src/tides-panel.tsx`: `NextTide` falls back to `nextDayTide` after today's last tide, shows `widgets.tides.next.tomorrow` as the heading, counts down to its `at` with the existing countdown strings, and shows the station line in the band.
  - `packages/widgets/tides/src/manifest.ts` and `locales/*.json`: add `widgets.tides.next.tomorrow`.
- **i18n:** New key `widgets.tides.next.tomorrow` in six locales (e.g. en "Tomorrow's first tide", pt-BR "Primeira maré de amanhã").
- **Flags:** None.
