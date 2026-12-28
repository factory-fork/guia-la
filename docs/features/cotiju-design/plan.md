# Plan: the cotiju.app design

- **Order of work**, one pull request each:
  1. Theme, bottom bar and home page (#218, #219).
  2. Boats and tides (#226, #227).
  3. Places: kinds, search, list and drawn map, place page (#220 to #225), and
     the drawn map as the still map for when tiles can't load (D-30 e, f).
  4. Moto-taxi as individual drivers (#229), under the rule for naming a person
     (D-31).
  5. Weather (#228): see [the weather plan](../weather/plan.md) and
     [spec](../weather/spec.md); the source is Open-Meteo under D-32,
     `proposed`, pending owner approval.
- **Files of the first:** `packages/ui/src/{tokens,theme}`,
  `apps/app/src/app/[locale]/index.tsx`, `apps/app/src/app/_layout.tsx`,
  `apps/app/src/components/{bottom-bar,drawn-map,next-boats,river-strip}.tsx`,
  `apps/app/src/lib/{bottom-bar,river-day}.ts`,
  `apps/app/src/data/destination-art.ts`, `apps/app/assets/art`.
- **Files of the fourth:** `packages/contracts/src/{checked-content,local-service}.ts`,
  `packages/core/src/driver.ts`, `packages/db` (the `driver` column, migration
  0004), `apps/api/src/routes/v1/services.ts`, `tools/launch/content-sql.ts`,
  `packages/widgets/local-services`, `apps/app/src/widget-hosts/local-services.tsx`.
  Its risk is a person listed without a yes; the content file refuses that, and
  `checked-content.test.ts`, `launch.test.ts` and `screen.test.tsx` hold it.
- **Tests that prove the first:** `river-day.test.ts`, `bottom-bar.test.ts`,
  `destination-art.test.ts`, `home.dom.test.tsx`, the raw-HTML checks of
  `s1-cluster-check.mjs`, and the journeys on a 320 px phone.
- **Riskiest step:** the navigator's room next to the bar, on every page.
- **Rejected:** a tab navigator (it would remount the widget routes that the
  registry composes); expo-image on the web (it leaves the exported page with no
  pictures); a curve through the tide's turns.
