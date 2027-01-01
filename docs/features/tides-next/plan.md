# Plan: tides-next

- **Files that change:**
  - `docs/features/tides-next/{intent.md,spec.md,plan.md}`
  - `apps/api/test/tides.test.ts` (red tests first)
  - `apps/api/test/tides-route.test.ts` (red tests first; the details query)
  - `apps/app/src/data/api.test.ts` (red tests first: the reader asks with details=1, asks once more without it when refused or when the request fails without a response, and not after a 500; what it opens on a stalled connection)
  - `tools/offline/offline.test.ts` (red tests first: separate entries, old-address fallback)
  - `packages/contracts/src/tides.test.ts` (new red test)
  - `packages/widgets/tides/src/fixtures.ts` (test fixture with `next_day_tide`)
  - `packages/widgets/tides/src/view.test.ts` (red test first)
  - `packages/widgets/tides/src/screen.test.tsx` (red tests first; existing band expectation updated for the station line)
  - `apps/api/src/tides.ts`, `apps/api/src/routes/v1/tides.ts`
  - `apps/app/src/data/api.ts`
  - `apps/app/src/lib/offline-worker.ts`, `apps/app/src/lib/offline-worker.dom.test.ts` (red tests first)
  - `tools/offline/sw.js`
  - `packages/contracts/src/tides.ts`, `packages/contracts/openapi.json` (regenerated)
  - `packages/api-client/src/operations.gen.ts` (regenerated)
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
  7. Compatibility round (review): gate `next_day_tide` behind `details=1`, ask with it in `readTides`, keep the offline addresses apart with the old-address fallback, and prove the band drops at midnight. Regenerate the client, rerun the same files, and append the real red and green runs to the evidence.
  8. Rollback round: when the key is refused or there is no answer at all, `readTides` asks once more without it and returns that answer whole; a 500 is not asked again. Add the red tests first, then the change, and append the real red and green runs to the evidence.
  9. Stalled connection round (owner's question on 2026-12-31, about a better caching strategy): `readTides` reads the browser's saved tides itself after 4.7 seconds, so it no longer depends on which offline worker is in charge. An expired saved answer is skipped. The read that saves answers for offline use (`offline-worker.ts`) leaves that look out (`saved: false`) and gives up after 10 seconds, so it never blocks a later try. Red tests first.
  10. Clock round (review): the look at the saved tides goes by the API's time when `readServerTime` has read it in time, red tests first. Generated cases around 21:00 local and the validity edges (SPEC.md 9) cover the next day's tide in the API and in the table view.
  11. Slow connection round (#289, #296): the offline worker waits up to 15 seconds instead of 4 when the saved tides have expired; the tide screen counts from the API's time that an earlier screen learned (`use-server-clock.ts`); the boats and the services get the tides' 10-second limit in `offline-worker.ts`. Red tests first, in `offline.test.ts`, `offline-worker.dom.test.ts` and `tides.dom.test.tsx`.
- **Tests that prove it:**
  - `apps/api/test/tides.test.ts`: published table returns `nextDayTide` for the first point of the next local day with its turn; last covered day has none even when points exist for the next day. Generated cases around 21:00 local and at the edges of the table's validity.
  - `apps/api/test/tides-route.test.ts`: route serializes `next_day_tide` with destination local time, and omits it on the last covered day; without `details=1` the answer has no field and is exactly the detailed one minus it; `details=2` is a 400.
  - `packages/contracts/src/tides.test.ts`: `tideDataSchema` parses both a table answer without `next_day_tide` (old saved answer) and one with it.
  - `packages/widgets/tides/src/view.test.ts`: `toTidesView` carries `nextDayTide` from the payload and keeps validUntil expiry, also in generated cases around 21:00 local and at the expiry instant.
  - `packages/widgets/tides/src/screen.test.tsx`: after the last tide with a next-day tide the band shows tomorrow's heading, time, height, countdown and station; the normal band also shows the station next to the time; at midnight the host's updated now removes the band and shows the expired state.
  - `apps/app/src/data/api.test.ts`: `readTides` asks with `?details=1` for the build's destination; it asks once more without it when the API refuses the key or does not answer, returns the second failure instead of throwing, and does not ask again after a 500. When the connection stalls it opens the newest saved answer before 5 seconds without a second request, lets an answer at 4.6 seconds come first, skips an expired saved answer (by the API's time when known, whatever the phone's clock says), and keeps waiting when nothing usable is saved. `apps/app/src/lib/offline-worker.dom.test.ts`: the read for offline use skips the page's own look at the saved answers, and one that never ends doesn't stop a later screen from asking again.
  - `tools/offline/offline.test.ts`: the address with `details=1` is its own entry, and offline it opens the answer saved under the address without it; when both are saved, the one with the later `meta.generated_at` opens, also after a rollback; a phone with no room keeps what it had.
- **Risks and the riskiest step:**
  - Month/year ends: reusing the `validFrom`/`validUntil` coverage rule (with the `- 1000 ms` second precision) is what keeps the next-day tide from leaking past the table's window.
  - DST/skipped days: compute the next local day's bounds with the existing `startOfLocalDay`/`endOfLocalDay` on the current day end, not a 24 h guess.
  - Regenerating `openapi.json` must not change unrelated generated surfaces; check the diff.
- **Rejected options:**
  - Computing tomorrow on the device: forbidden; the server sends instants and local times.
  - A separate endpoint/query for tomorrow's tide: out of scope and costs a second request.
  - Replacing the station note below the list: the requirement says the note stays; the band gets a short station line.
