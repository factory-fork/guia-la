# Verification and changes

1. Reproduce missing storage, API projection, local midnight, partial information and tab behavior in the launch, route detail and widget tests. Keep regression cases for missing fields and invalid amounts.
2. Extend packages/contracts, the launch sample and content SQL. Append one nullable JSON column in packages/db. Use ADD COLUMN to preserve the old projection and avoid rebuilding D1 tables.
3. Validate optional details on read in apps/api/src/boats.ts. Reuse the local date from boat-schedules.ts and routes/v1/boats.ts. Reject expired quotes for future departures too.
4. Render in packages/widgets/transport and apps/app/src/components/next-boats.tsx. Check six catalogs, phone layout and keyboard interaction. Update launch and design documentation.
5. Run the workspace, migration, parity and browser checks. Exercise old reads on the new schema locally without contacting production.

6. Review the boat migration, numbered 0006 now that main's place details took 0005, and refresh the migration directory digest in packages/db/src/schema.test.ts. Probe the migration log once in the test-only migrate.ts so fixtures stay inside D1’s 50-request budget. Recheck place writes, isolation, migration retries and workerd.

7. Reproduce the review findings in the route, Home and timetable suites. Confirm the holiday coverage range, preserve independent facts, share the currency formatter, translate payment notes, and repeat the old-reader check.

## Changed files

- Content and wire contracts in packages/contracts/src/{boat-details,boat-schedules,boats,checked-content,index}.ts and packages/contracts/openapi.json.
- Storage in packages/db/drizzle/0006_boat_details.sql, its snapshot and journal, packages/db/src/{schema/transport,migrate,schema.test}.ts and tools/launch/{content-sql,sample-content,launch.test}.ts. The previous-release check is tools/launch/check-boat-rollback.mjs.
- API in apps/api/src/{boats,boat-schedules,routes/v1/boats}.ts and apps/api/test/boat-route-detail.test.ts.
- Home in apps/app/src/components/{next-boats,home.dom.test}.tsx, shared formatting in packages/ui/src/{format-brl,index}.ts and the transport widget's format, next-departure, schedules, samples, tests and six catalogs.
- Rollback and offline safety in apps/app/src/data/api.test.ts (the reader change is in api.ts), apps/api/src/middleware/cache.ts, apps/api/test/{boats-provenance,priced-boat.test-helper}.ts, tools/offline/{sw.js,offline.test.ts,fixtures/previous-sw.js}.
- Feature notes, Cotiju design spec, launch runbook and phone evidence under docs.

## Risks

- Editors must supply complete holiday dates within the stated interval. Code can check the interval but cannot discover missing holidays. Keep uncertain quotes off individual sailings.
- Launch rollback needs the previous site to read the expanded database. Rehearse with its actual parser and loader. No live rollback is part of these checks.
- Browser keyboard and panel checks do not exercise physical phones, native builds or spoken screen-reader output. Review screenshots separately from reference image approval.

## Deviations

The generated table rebuild was replaced with one nullable column for D1 compatibility. The sixth migration exposed a test fixture request limit, so the test migrator probes for its log once per invocation. The review added explicit holiday coverage because a nonempty list alone could be stale. The shared UI formatter and previous-release rehearsal replace duplicated formatting and an incomplete rollback check.

Follow-up review found that a failed clock request could leave prices visible indefinitely. The app API readers and use-boat-read hook now apply the server interval to Home and Transport. The offline worker removes prices when serving saved routes, including older caches. The checked-content contract checks nested fare sources. Cover these paths in the reader, Home, Transport host, offline and contract suites.

The previous client validates strict response schemas. Keep default v1 responses unchanged and opt into details by query string so caches distinguish the two formats. Test legacy payloads, separate fare attribution, four distinct day rates and saved schedule lists. The node-forge security update is already on main (see docs/features/node-forge-audit).

A delayed first render checks the elapsed deadline before showing any price. Detailed offline reads prefer their own saved response and fall back to a sanitized pre-upgrade timetable when necessary. Legacy requests never use a detailed cache entry.

After review (PR #242 fix round), main's place details took migration 0005. The boat details migration is now 0006_boat_details.sql with its own snapshot and journal entry, and the previous-release check applies it after main's 0005. `readNextBoats` and `readBoatRoute` ask once more without details when the API answers 400 bad_request, so a tab open across `launch:back` keeps its boats; no other refusal is asked again.

The worker of the previous release can still be in charge of a page that runs this app. It kept a detailed route answer and replayed it offline with prices whose day had passed, and `timeFares` started their deadline anew. The API now answers details=1 as no-store, which that worker and the browser keep nowhere. This worker keeps the timetable itself, without its prices, in the same cache: it still opens offline, and nothing the older worker can replay carries a price. Under the older worker an offline page has no saved detailed timetable, so `readBoatRoute` asks once more without details when there is no answer at all (status 0): that worker finds the route the previous release saved under the address without the key, which carries no prices. That answer is due at once (`fareDeadline: 0`), so the open page asks again after 15 seconds and a short loss of network does not leave it without prices. This worker's saved copy has no prices either and looks like a live answer, so `useBoatRead` also reads again when the connection returns. tools/offline/fixtures/previous-sw.js holds that worker's source (main at 67965cdd, byte for byte) for the tests, and apps/api/test/priced-boat.test-helper.ts hands them the API's own priced answer. `cache()` in apps/api/src/middleware/cache.ts takes a `noStore` predicate for this.

The weekday rate is named by its days in pt-BR, nl and fr ("Segunda a sexta", "Maandag tot en met vrijdag", "Du lundi au vendredi"): it covers Monday to Friday, a listed holiday aside, and is no working-days rate. en, es and de already named the days.

## Saved route identification (#274)

Mark only sanitized route replays in tools/offline/sw.js; propagate the validated success marker through packages/api-client/src/client.ts and apps/app/src/data/api.ts. Keep the cache contents, network responses, timeout selection and other resources unchanged. Reader and worker tests cover the marker, unpriced live answers and stripping cached prices; run `node_modules/.bin/vitest run tools/offline/offline.test.ts apps/app/src/data/api.test.ts packages/api-client/src/client.test.ts`. Also exercise slow and 503 fallbacks, legacy entries and late writes without allowing prices into saved responses. The marker initiates the existing deadline mechanism; bounded retries are a separate task.

Baseline on committed tests: 2 failed, 112 passed (missing replay header and missing immediate fare deadline). After implementation: 3 test files passed, 114 tests passed.

## Open-route retry follow-up (#274)

`apps/app/src/hooks/use-price-recovery.ts` makes every automatic read of `useBoatRead`: at the deadline, on the return of the connection, and after 15, 30, 60 and 120 seconds while a saved or expired answer is on the screen. Then it stops until the connection returns or a priced answer expires. This replaces the 15 second read of a saved answer and the endless `useMoreBoats` interval inside `useBoatRead`; the hosts keep their own `useMoreBoats` for a timetable that ran out, and a read they start moves the next retry back.

One timer serves an episode, keyed by the input. A page that is hidden or offline asks nothing: a read that fell due then is made once on the return, and the budget is never started over. Prices still go at their deadline on a hidden page.

Reconnects follow the same growing delays, even when nothing is stale: with no saved answer and refreshes that fail, the first return reads at once and later ones share one read after 30, 60 and then every 120 seconds.

`boat-retry.dom.test.tsx` covers this, with the 503 and slow cases through the real `tools/offline/sw.js`, client and reader.

Red, with the hook as committed before this change: `boat-recovery.dom.test.tsx` 2 failed (the timetable is shown, the new price never comes), `boat-retry.dom.test.tsx` 9 failed, 5 passed. Green, with it: 2 and 14 passed.

The corrected `boat-recovery.dom.test.tsx`, run on the tree of 5d2850eb (before the recovery hook), fails in both the 503 and the slow case at its last assertion only: the timetable is shown without fares and `"weekday":222` never comes. The reconnect test in `boat-retry.dom.test.tsx` failed in both cases before the shared delay (one read for each reconnect) and passes with it.
