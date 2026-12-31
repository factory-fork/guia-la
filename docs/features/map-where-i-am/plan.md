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

## Files that change

- `docs/features/map-where-i-am/{intent.md,spec.md,plan.md}`
- `docs/features/cotiju-design/spec.md`
- `docs/evidence/2026-12/map-where-i-am/runs.txt`
- `packages/map/src/{contract.ts,map.web.tsx,map.web.test.tsx}`
- `packages/widgets/places/src/{map.tsx,map.test.tsx}`
- `packages/widgets/places/locales/{en,pt-BR,es,fr,nl,de}.json`
- `apps/app/src/lib/{where-i-am.ts,where-i-am.test.ts,nearby.ts,nearby.test.ts}`
- `apps/app/src/hooks/use-where-i-am.ts`
- `apps/app/src/widget-hosts/places.tsx`
- `apps/app/src/app/[locale]/places/index.tsx`
- `apps/app/src/app/[locale]/privacy.tsx`
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`
- `apps/app/src/components/{places-shared-search.dom.test.tsx,privacy-page.dom.test.tsx}`
- `apps/app/e2e/map.spec.ts`

## Risks

- The position must stay out of MapView's `key`, or every press rebuilds the
  map and loses the visitor's place on it.
- `navigator.geolocation` is absent on native and during the static export:
  availability is decided after mount, never during the first render.
- A module-level store leaks between tests: every test resets it.
- Missing locale keys fail `pnpm i18n:check`; placeholders must match.
- The full suite is too heavy for this machine, so only the touched files,
  typecheck, lint and the i18n check are run, and the e2e case is written but
  not run here.
