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
