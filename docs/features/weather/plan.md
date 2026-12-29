# Plan: weather for Cotijuba

- **Files that change:**
  - **Docs (this task):** `planning/decisions.md` (D-32),
    `docs/adr/ADR-0034-d32-weather-source.md`, `docs/adr/README.md`,
    `docs/spikes/08-upstream-providers.md`, `docs/human-todo.md` (item 18
    points to D-32, not ticked), this feature folder, and the links from
    `docs/features/cotiju-design/{spec,plan}.md`.
  - **Contracts and client:** new `packages/contracts/src/weather.ts` (schema
    and params), export from `packages/contracts/src/index.ts`, operation in
    `packages/contracts/src/operations.ts`, OpenAPI output in
    `packages/contracts/src/openapi.ts`, generated client files in
    `packages/api-client/src/`.
  - **Database and ingest:** new D1 migration under `packages/db/drizzle/`
    (next number after `0004`), schema under `packages/db/src/schema/` and
    repository read/write in `packages/db/src/`, new weather adapter/job
    files under `apps/api/src/ingest/` (provider interface, Open-Meteo adapter,
    validation, retry/job, D1 store), touching `apps/api/src/scheduled.ts`.
  - **API:** new route handler `apps/api/src/routes/v1/weather.ts` over the
    pure `apps/api/src/weather.ts`, wired in `apps/api/src/app.ts` and
    `apps/api/src/route-table.ts`; the launch check and measurement ask it too
    (`tools/launch/{check-site,measure}.ts`), and the local browser tests get a
    labelled made-up forecast (`tools/local-api/synthetic-seed.ts`).
  - **Launch worker:** `tools/launch/worker-config.ts` (weather-only cron),
    `tools/launch/launch.test.ts` (replace the no-cron test), and any launch
    build/config test it affects.
  - **Pages and widget:** `apps/app/src/app/[locale]/weather.tsx` (new),
    `apps/app/src/app/[locale]/index.tsx` (header pill and home card),
    weather components/data helpers under `apps/app/src/`, weather icon
    assets drawn or licensed by us, six app catalogs under `apps/app/src/i18n/`,
    `packages/widgets/tides/src/weather-card.tsx` and its six catalogs/tests
    (replace "no source"), and `tools/launch/old-app.ts` for `/weather` and
    `/clima`.
  - **Offline:** `tools/offline/sw.js` kept without a weather cache entry, plus
    offline tests.
  - **Not changed:** `SPEC.md`, `AGENTS.md`, `docs/security/*`,
    `apps/app/package.json`, `apps/app/app.config.*`, `pnpm-lock.yaml` or any
    package manifest.

- **Order of work:** failing tests first, committed red before the code (D-15).
  1. **Weather adapter and validation (red):** recorded Open-Meteo answers,
     429, timeout, schema rejection, retry bound, high/low from Belem hourly
     values within 0.3 °C of daily fields, preceding-hour semantics
     (`17:00` = 16:00–17:00), Belem midnight and the 3-hour limit at its edges.
     Then the adapter, schema validation and `WeatherProvider` interface.
  2. **D1 storage and ingest job (red):** migration test that one last-good
     forecast per destination stores source and fetch time; failed attempt
     keeps the last good row and logs; next migration number passes the
     migration guard. Then the migration, repository methods and job reusing
     the tide retry/clock/timeout pattern.
  3. **Launch Worker cron (red):** replace the "starts no scheduled work" test
     with one proving the weather cron is present on test and live and that
     `handleScheduled` can never run the synthetic tide job on either; measure
     each scheduled run's CPU against the 10 ms free-plan limit and report the
     number. Then add the weather-only trigger in `worker-config.ts` and wire
     the scheduled entry.
  4. **Public weather endpoint (red):** route contract tests (strict
     envelope, available and unavailable shapes, no numbers when unavailable,
     >3 h unavailable and exactly 3 h valid, server-clock only), route-table,
     OpenAPI and generated-client checks. Then implement route, contract,
     OpenAPI and client.
  5. **Pages and texts (red):** home pill/card and weather page order in
     pt-BR and en, 320 px layout, unavailable state (home leaves weather out,
     weather page says why and retries), rain "likely" at 50% and not below,
     UV note from 3 up, no beach advice, preceding-hour labels, Belem time from
     the server, Open-Meteo link + CC BY 4.0 + rounding note, six locales.
     Then implement the app weather page, home changes, components, icons and
     strings.
  6. **Tides card, old addresses and offline (red):** tides card no longer
     says "no source"; `/weather` and `/clima` answer 302 to the new page;
     offline worker stores no weather copy and pages show unavailable offline.
     Then update the card, `old-app.ts` and offline tests.

- **Tests that prove it:** adapter with recorded answers, 429 and timeout,
  schema rejection, bounded retries; 3-hour limit at its edges; Belem midnight
  and day boundaries; high/low within 0.3 °C of daily fields in the check;
  preceding-hour computation; cron routing on test and live with synthetic
  tides impossible; measured scheduled CPU under 10 ms; route contract,
  route-table and OpenAPI/client generation; both pages in the unavailable
  state; home and weather in pt-BR and en at 320 px; all six locale catalogs;
  old-app redirects; offline worker no-saved-copy; i18n key check. Mobile
  screenshots in pt-BR and en (working and unavailable) belong in the PR
  evidence.

- **Risks and the riskiest step:** the riskiest step is the launch Worker cron
  change, because the current no-cron rule protects the site from made-up tide
  data; the replacement test must prove the weather cron runs and the
  synthetic tide job cannot run on test or live. Other risks: shared
  Cloudflare IP rate limits cause 429s, so bounded retries and last-good data
  must hold; the 3-hour limit and offline no-save rule must never show stale
  numbers; preceding-hour values are easy to mislabel as future hours;
  Open-Meteo's model mix and licences can change; the answering grid point is
  about 9.6 km away, so wording must not claim an on-island measurement; the
  10 ms free Workers CPU budget must be measured; adding a widget package
  would touch manifests/lockfile, so the page stays an app route.

- **Rejected options:** a new widget package for weather (needs `package.json`
  and lockfile changes and is not needed for `/<locale>/weather`); asking for
  daily high and low as two extra variables (12 variables would count as more
  than one call; derived from hourly and checked within 0.3 °C); requesting
  `ecmwf_ifs` alone (no UV), or picking `ukmo_seamless` (different model and
  CC BY-SA); MET Norway today (Open-Meteo's free terms fit while there are no
  ads or subscriptions; MET Norway stays the fallback); a daily refresh
  (cannot satisfy the 3-hour limit); saving a forecast offline; reading the
  phone clock or device timezone; exposing old forecast numbers when stale;
  phones calling Open-Meteo; a paid Open-Meteo plan without the owner.
