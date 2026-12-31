# Plan: "Where I am" on the places map

## Order of work

1. **Red (docs and failing tests committed first):**
   - `docs/features/map-where-i-am/{intent.md,spec.md,plan.md}` and the line
     about "where I am" in `docs/features/cotiju-design/spec.md`.
   - `packages/map/src/map.web.test.tsx`: a visitor mark with an accessible
     name and a shape of its own; `easeTo` on a normal move and `jumpTo` with
     reduced motion; a moved visitor does not create a second map.
   - `packages/widgets/places/src/map.test.tsx`: no ask before the press, one
     press one `locate`, the waiting label and no second press, a mark only
     inside `bounds`, outside/refused/not-found messages, no button without
     geolocation, no button in the list fallback.
   - `apps/app/src/lib/where-i-am.test.ts`: no call before the press; one
     `getCurrentPosition` per press with the exact options; no
     `watchPosition`; success, refusal and timeout; asking again after a
     failure; nothing written to storage, cookies or the address; a device
     without geolocation.
   - `apps/app/src/lib/nearby.test.ts`: `nearestFirst` order and no mutation.
   - `apps/app/src/components/places-shared-search.dom.test.tsx`: the list
     keeps today's order and says nothing without a position; with one it puts
     the nearest first and says so.
   - `apps/app/src/components/privacy-page.dom.test.tsx`: the English page no
     longer promises never to ask, names the press and the phone, mentions
     OpenFreeMap for the moved map, and carries the new date.
   - `apps/app/e2e/map.spec.ts`: one Playwright case with a granted
     geolocation context.
   - Run the targeted files and keep the verbatim RED output.
2. **Green (implementation):**
   - Locale keys in the six widget catalogs and the six app catalogs.
   - `apps/app/src/lib/where-i-am.ts` and
     `apps/app/src/hooks/use-where-i-am.ts`.
   - `packages/map/src/contract.ts` visitor props;
     `packages/map/src/map.web.tsx` visitor marker and reduced-motion move.
   - `packages/widgets/places/src/map.tsx` button, messages and visitor.
   - `apps/app/src/widget-hosts/places.tsx` passes the hook's value.
   - `apps/app/src/lib/nearby.ts` `nearestFirst` and the places list use it.
   - `apps/app/src/app/[locale]/privacy.tsx` date, and the privacy bodies in
     the six app catalogs.
   - Never edit or weaken the reproducing tests.
3. **Verify and record:**
   - `VITEST_MAX_WORKERS=2 pnpm exec vitest run <the touched test files>`
   - `pnpm typecheck`
   - `pnpm exec eslint <changed files>`
   - `pnpm i18n:check`
   - Verbatim RED and GREEN outputs go to
     `docs/evidence/2026-12/map-where-i-am/runs.txt`.

## Round 2 (review fixes: when the map moves)

Two bugs: pressing again did nothing when the browser returned the same
coordinates, and a position already known at mount took the map away from the
place it opened on.

1. **Red (tests first):**
   - `apps/app/src/lib/where-i-am.test.ts`: each successful answer is counted,
     the same place twice counts twice, a failure does not, reset clears it.
   - `packages/map/src/map.web.test.tsx`: the three visitor tests of round 1
     now ask for the move explicitly (`move`); a known visitor is marked and
     not moved to; each increase moves once, even to the same place; a first
     render after a press moves; a map built again keeps its mark and repeats
     no move; a label change never moves; no visitor means no move.
   - `packages/widgets/places/src/map.test.tsx`: a position known at open
     asks for no move; each new answer asks for one; a press before the map
     loaded keeps its move; a language change asks for none; outside the
     bounds places no mark.
   - Run the three files and keep the verbatim RED output.
2. **Green:**
   - `apps/app/src/lib/where-i-am.ts`: an answer count and
     `getWhereIAmAnswers`; `resetWhereIAm` clears it.
   - `apps/app/src/hooks/use-where-i-am.ts`: returns the count as `answers`.
   - `packages/map/src/contract.ts`: `move?: number`, beside the visitor.
   - `packages/map/src/map.web.tsx`: the mark effect (visitor and label only)
     and the move effect (each increase of `move`, only with a visitor).
   - `packages/widgets/places/src/map.tsx`: remember the count at open and
     pass `move`, the answers since.
   - `apps/app/src/widget-hosts/places.tsx`: the host type carries `answers`.
3. **Verify and record:** the three test files with
   `VITEST_MAX_WORKERS=2`, `pnpm typecheck`, `pnpm exec eslint` on the changed
   files; both runs go to `docs/evidence/2026-12/map-where-i-am/runs.txt`.

## Later rounds (browser runs and reviews)

Each has its failing test committed first; `runs.txt` quotes the runs.

- **Rounds 3 and 4 (real browser):** the mark gets its position before it is
  added to the map; what the hook returns is read through
  `useSyncExternalStore`, because the React Compiler keeps the result of a
  plain call. `apps/app/e2e/map.spec.ts` checks that the mark is in the middle
  after a press, a drag and a second press.
- **Rounds 5 to 7 (reviews):** round 2's shared answer count is gone. It could
  not tell which page a press was made on. `askWhereYouAre` resolves to
  whether that press found the visitor, and `PlacesMap` counts its own
  presses. The list that replaces a lost map shows the message too.
- **Rounds 8 to 11 (reviews):** the distance is the haversine one; "Nearest
  first" sits in the list's own live line; a successful press says so
  (`whereIAmFound`).
- **Rounds 12 to 14 (reviews and CI):** a press can be answered while no map is
  shown, because the map is still loading or has just been lost. That move
  waits for the next map. So `PlacesMap` keeps in `made` how many moves the
  shown map received, and takes only those off its count when that map goes
  away: the next map repeats none and misses none. The browser test measures
  the map each time, because the message under the button makes it shorter.
- **Round 15 (review):** the privacy text ties the loaded area to the map's
  move, not to the press: a refusal, or a visitor far from the island, moves
  nothing.

## Files that change

- `docs/features/map-where-i-am/{intent.md,spec.md,plan.md}`
- `docs/features/cotiju-design/spec.md`
- `docs/evidence/2026-12/map-where-i-am/runs.txt`
- `packages/map/src/{contract.ts,map.web.tsx,map.web.test.tsx}`
- `packages/widgets/places/src/{map.tsx,map.test.tsx,map-load.test.tsx,index.ts}`
- `packages/widgets/places/locales/{en,pt-BR,es,fr,nl,de}.json`
- `apps/app/src/lib/{where-i-am.ts,where-i-am.test.ts,nearby.ts,nearby.test.ts}`
- `apps/app/src/hooks/use-where-i-am.ts`
- `apps/app/src/widget-hosts/places.tsx`
- `apps/app/src/app/[locale]/places/index.tsx`
- `apps/app/src/app/[locale]/privacy.tsx`
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`
- `apps/app/src/components/{places-shared-search.dom.test.tsx,privacy-page.dom.test.tsx,favorites.dom.test.tsx}`
- `apps/app/e2e/map.spec.ts`

## Risks

- The position must stay out of MapView's `key`, or every press rebuilds the
  map and loses the visitor's place on it.
- `navigator.geolocation` is absent on native and during the static export:
  availability is decided after mount, never during the first render.
- A module-level store leaks between tests: every test resets it.
- Missing locale keys fail `pnpm i18n:check`; placeholders must match.
- The full suite is too heavy for this machine, so only the touched files,
  typecheck, lint and the i18n check are run there. The e2e case and the full
  suite run on another computer and in CI.
