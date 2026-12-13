# Plan: Phase 08 visitor widget verticals

- **Files that change:** This packet describes future edits in the table. Paths used for new modules are proposed. The current planning change consists of intent, spec and plan.
- **Order of work:** Land prerequisites and gates first. Commit each behavior's failing test before its implementation, then quote the red and green runs in PR evidence under D-15.
- **Tests that prove it:** Use the exit matrix below against versioned public fixtures and the actual composed web and Android entry points.
- **Risks and the riskiest step:** S6 is the first technical risk and has an explicit fallback. Snapshot validity and contact publication carry the largest data risks.
- **Rejected options:** See below for choices excluded from this slice.

## PR units

In this table, **W** means `packages/widgets/`, **API** means `apps/api/src/`, and **C** means `packages/contracts/src/`. Client operation changes include generated output in `packages/api-client/src/`. Each lettered unit targets about 300 changed lines or fewer. If tests, catalogs or generated output force a split, update this plan in the same commit and keep each behavior with its red-first test and complete locale coverage.

| ID | Depends on | Files or surfaces | Red tests first | Main risk | Tier |
| --- | --- | --- | --- | --- | --- |
| 08-0 Gates | Phase 06 landing, Phase 05 harness | `tools/` and existing CI gates | Missing locale and forbidden import fail | False-green jobs | HARD |
| 08-1a S6 experiment | 08-0 | Scratch dev build, `docs/spikes/S6.md`, D-05 evidence pointer (100–250 lines). Record Phase 06's pending EAS project linkage and native build route. Use authorized local dev builds where available. | Record offline-region, restart and attribution results on Android/iOS, or exact build, licensing or offline-pack blocker. Verify the D-05 link resolves to the pilot cost worksheet with traffic assumptions, quota and measured or bounded cost. | Native support and tile rights | HARD |
| 08-1d Map decision and contract | 08-1a report, including a blocked report, 08-8ci | S6 disposition and `packages/map/src/contract.ts` | Reject malformed geometry. Choose MapLibre only with qualifying evidence, otherwise choose licensed static map plus external maps links. | Premature dependency choice | HARD |
| 08-1b Web adapter | 08-1d | `packages/map/src/map.web.tsx` and adapter tests | Marker/link actions in selected mode; unavailable tiles retain usable controls | Attribution and export | HARD |
| 08-1c Native adapter | 08-1d | `packages/map/src/map.native.tsx`, adapter tests and selected-mode SDK/manifest declarations | Offline region or local static asset with network disabled, plus external map intent. Fallback requires no MapLibre native dependency. Record device evidence when a build is available. | Native boot | HARD |
| 08-2p Places inventory paging | 08-0, 08-8ci | Places cursor using the read boundaries below, with `packages/db/src/repository.ts` and paging tests in preparation | Enumerate published eligible slugs past the existing list limit, enforce destination-scoped stable order and explicit exhaustion | Silent inventory truncation | HARD |
| 08-2g Places gallery preparation | 08-0, 08-8ci | Proposed `C/place-gallery.ts`, versioned `packages/fixtures/<destination>/place-galleries.json`, fixture assets and validator tests. Split contract tests from fixture validation if needed. | Reject invalid URLs, localization or rights metadata; verify fixture assets and include an API-only place with cleared photos and one with no photos | Unlicensed or inaccessible photos | HARD |
| 08-2h Places gallery read | 08-2g | `C/place.ts`, `C/operations.ts`, `API/routes/v1/places.ts`, API gallery catalog loader, Places route/operation tests and generated artifacts. Land loader and catalog tests ahead of the wire change if needed. | Default response still parses under the existing strict schema. Opt-in exposes localized ordered photos and credits for a published API-only place, an empty array for no photos and no gallery from another tenant or unpublished place. | Media disclosure or client breakage | HARD |
| 08-2i Places export inventory | 08-2p, 08-2h | `tools/export-place-inventory.ts`, generated per-destination public inventory and tool test | Follow inventory cursors to exhaustion and validate and freeze each slug's gallery-bearing public detail in all six locales; fail export on incomplete reads, mismatches or duplicate slugs | Missing pages or cross-tenant inventory | HARD |
| 08-2a Places list | 08-2i, 08-8ci | `W/places/src/directory.tsx` and directory test | Search, typed category, partial reads and web inventory membership | Unexported slugs exposed | HARD |
| 08-2b Places detail | 08-2a, 08-8ci | `W/places/src/detail.tsx`, actions and detail test | Native detail requests opt-in gallery and renders the API-only fixture photos, alt text and credit. Verify empty gallery, failed image load, provenance and safe localized share link. | Broken deep links | HARD |
| 08-2j Places export bootstrap | 08-2i | Local API startup and existing export job wiring. Use the cutover boundaries below. | Fresh fixture API and profile inventory available to every CI export path | CI relies on a deployed API | HARD |
| 08-2e Places route cutover | 08-2b, 08-2j, 08-8ci | Existing localized Places routes and `apps/app/e2e/no-js.spec.ts`; use the cutover boundaries below | One route owner; API-only slug linked by directory and exported in all six locales with JS disabled, six hreflang links plus x-default, localized OG fields and correct alternate locales. Raw HTML includes the populated gallery with localized alt text and credit. A second API-only slug with an empty gallery keeps a usable detail. | Metadata drift | HARD |
| 08-2c Places map | 08-2e, 08-8ci, 08-1b and 08-1c in selected mode | W places map and manifest | Markers or fallback place actions open detail; list survives unavailable basemap | Permission and bundle drift | HARD |
| 08-3a Boat provenance and reads | 08-0, 08-8ci | Read units below, plus separate `C/boats.ts` and `API/routes/v1/boats.ts` next-departure provenance change with contract and `apps/api/test/boats-route.test.ts` coverage | Each departure carries source and checked-at from its matching published schedule; validate scope and bounds. Default wire shape still parses with the existing strict schema. Opt-in provenance parses with the new schema. | Wrong schedule provenance | HARD |
| 08-3b Transport screens | 08-3a, 08-8ci | Separate next card and schedule list/detail PRs in W transport with component tests | Local day boundary, no service, invalid/expired result and correct provenance independently on next card and route detail | Wrong travel advice | HARD |
| 08-4p Tide status prerequisite | 08-0, 08-8ci | Storage/ingest and HTTP PRs below | Station A success cannot mask station B failure or supply its last-good fetch | Cross-station status | HARD |
| 08-4a Tides | 08-4p, 08-8ci | W tides, tide fixtures and curve tests | Series ends mid-month, expires after midnight, matching-station failed fetch, source and checked-at | Reviving expired predictions | HARD |
| 08-4b Weather card | 08-4a, 08-8ci | W tides weather card, component test and catalogs | Missing feed gives localized unavailable state with no values | Implying live coverage | HARD |
| 08-5a Services read | 08-0, 08-8ci | Read units below | Published/tenant scope and consent-safe projection | Contact disclosure | HARD |
| 08-5b Services screen | 08-5a, 08-8ci | W local-services and component test | No call action without public contact; intercepted synthetic intent; provenance | Unintended calls | HARD |
| 08-6a Snapshot core | 08-0, 08-8ci | `packages/core/src/public-snapshot.ts` and unit tests | Version, tenant/locale/query isolation, atomic writes, boat/tide expiry | Stale answers reused | HARD |
| 08-6b Web offline | 08-6a | App shell, Workbox and web storage adapter test | Warm load offline, cold load bounded and no editor cache | Shell/storage mismatch | HARD |
| 08-6c Native offline | 08-6a | App native storage adapter and emulator persistence test | Airplane mode after restart; malformed cache isolated | Device persistence | HARD |
| 08-6p Places snapshots | 08-2c, 08-6b/c | W places list/map and detail loaders in separate PRs with loader tests | Cache current search inventory and visited details; cached detail opens after restart and map works without tiles | Offline dead ends | HARD |
| 08-6t Transport snapshots | 08-3b, 08-6b/c | W transport next loader and schedule list/detail loaders in separate PRs with loader tests | Expired next suppressed; cached schedule retains provenance and validity | Stale departures | HARD |
| 08-6w Tides/weather snapshots | 08-4b, 08-6b/c | W tides loaders and offline tests | Expired curve suppressed, weather unavailable offline | False current data | HARD |
| 08-6s Services snapshots | 08-5b, 08-6b/c | W local-services loader and offline test | Directory remains navigable with cached synthetic records and original timestamps | Missing offline directory | HARD |
| 08-7p Trail storage | 08-0, 08-8ci | `packages/db/src/schema/local.ts`, next `packages/db/drizzle/` migration and DB migration tests | Upgrade existing rows, round-trip geometry/elevation, reject invalid shapes at the appropriate validation boundary | Invalid geometry or destructive upgrade | HARD |
| 08-7a Trails read | 08-7p | Read units below | Tenant scope, malformed geometry and unpublished rows | Invalid public payload | HARD |
| 08-7b Trails screen and snapshots | 08-7a, 08-8ci, 08-1b and 08-1c in selected mode, 08-6b/c | W trails list/detail, Serra manifest and a separate W trails snapshot loader PR with its own test | Cached geometry and elevation remain available with missing tiles | Coupling geometry to tiles | HARD |
| 08-7c Guides read | 08-0, 08-8ci | Read units below | Published-only Serra scope and public field allowlist | Personal details leaked | HARD |
| 08-7d Guides screen and snapshots | 08-7c, 08-8ci, 08-6b/c | W guides directory, Serra manifest and a separate W guides snapshot loader PR with its own test | Synthetic label, provenance and cached/empty states | Demo mistaken for real directory | HARD |
| 08-8a Shared state | 08-0 | `packages/ui/src/async-state.tsx` and unit tests | Hung read settles under five seconds and retry recovers | Unbounded loading | HARD |
| 08-8ci Web CI gate | 08-0, 08-8a | Playwright launch and reporting, existing workflow wiring and a Phase 06 placeholder proof. Use the failure gate boundaries below. | A planted timeout or missing retry control on the placeholder fails CI and still publishes the report. A working error/retry path passes. | False-green evidence | HARD |
| 08-8n Android runner and S13 | Phase 06, recorded owner authorization | Runner builds, emulator install and S13 smoke. Use the Android activation boundaries below. | Evidence of a clean-runner APK boot and measured S13, with a recorded activation decision | Missing binary or flaky runner | HARD |
| 08-8m Maestro proof | 08-8ci, accepted 08-8n and recorded activation | Native placeholder flow and reports on the approved cadence. Use the Android activation boundaries below. | Red and green native failure/retry proof | False-green native evidence | HARD |
| 08-8b State matrix | 08-8ci, 08-8m, 08-6p/t/w/s, 08-7b/d, 08-9 | Evidence index and cross-widget isolation test only | Reject missing screen/platform evidence. Inject one endpoint 5xx and show adjacent widgets work. | Partial route coverage | HARD |
| 08-9 Freshness | 08-6p/t/w/s, 08-7b/d | Config, dataset payload/snapshot and rendering units below | Distinct thresholds in composed profiles, dataset and record provenance, threshold edges and retained cached timestamps | False freshness | HARD |
| 08-10 Exclusion | 08-2c, 08-3b, 08-4b, 08-5b, 08-7b/d | `tools/` compose/exclusion harness, three export profiles and deep-link smoke | Inject excluded sentinel; reject omitted routes and runtime attempts to surface them | Exclusions pass on wrong export | HARD |
| 08-11 Docs and handoff | 08-8b, 08-10 | W READMEs, widget/onboarding docs and evidence index | Existing docs verifier and evidence audit | Missing rollout evidence | Non-hard |

### Read boundaries

Apply these boundaries to each public endpoint in these units:

| Unit | Mounted endpoint PRs |
| --- | --- |
| 08-2p | Places inventory cursor |
| 08-3a | Boat schedule list, then route detail in its own PR |
| 08-5a | Local services directory |
| 08-7a | Trails list, then detail in its own PR |
| 08-7c | Guides directory |

Prepare schemas, fixtures and any repository changes before exposing operations.
Keep the handler, classification, probes and generated artifacts in the same
PR when changing an existing operation too, including the Places gallery
(08-2h) and next-departure provenance (08-3a).
Budgets include tests and generated changes. If an endpoint approaches the
budget, extract unregistered projection/query helpers with unit tests into
preparation. Keep the mounted operation and its gate artifacts together, and
record any remaining generator-driven overage in the plan.

| PR | Files | Test boundary | Budget |
| --- | --- | --- | --- |
| Schema preparation | One of `C/{place,boat-schedules,local-services,trails,guides}.ts` and contract exports as needed | `C/public-reads.test.ts` validates shapes and bounds without changing the operation registry. | 60–180 lines |
| Fixture preparation | One resource fixture under `packages/fixtures/<destination>/` and its validator/seed tests. Reuse Places fixtures for cursor coverage. | Cotijuba schedules/services, Serra trails/guides. Validate shapes, rights/labels and known provenance. Trail seed tests round-trip geometry and ordered elevation. | 60–200 lines |
| Repository or projection preparation where needed | `packages/db/src/repository.ts` or unmounted API helper and focused tests, in separate PRs if needed | Cursor stable destination-scoped order and exhaustion beyond the list limit, or resource projection and malformed-row checks. | 80–250 lines |
| One endpoint | `C/operations.ts`, `API/routes/v1/<resource>.ts`, `API/app.ts` mount wiring as needed and `API/route-table.ts`, `packages/api-client/src/operations.gen.ts` and `packages/contracts/openapi.json` via `pnpm api:generate` | Extend `apps/api/test/operations.test.ts` with success/error probes for the operation and keep registry, route table and mounted routes in parity. Add a focused route test for bounds, published visibility, tenant isolation and allowlist as applicable. Run route parity, client codegen and OpenAPI snapshot gates together. | About 300 lines |

### Places cutover boundaries

Land 08-2j ahead of 08-2e. Run the fixture API and inventory generation in
each clean-runner job that produces a Places web export. Allocate a fresh
local database, apply the repo schema, seed published Places and galleries
from the versioned fixtures, start the API on loopback and wait for readiness.
Generate and validate inventory before invoking Expo and stop the API on job
exit. Resolve enabled destinations from the composed profile. Cotijuba-web
gets Cotijuba, Serra-web gets Serra, and flagship gets both in isolated output.
Keep the fixture API base build-only so it cannot become a deployed runtime URL.

| PR | Files or surfaces | Test boundary | Budget |
| --- | --- | --- | --- |
| 08-2j API bootstrap | Proposed `tools/places-export-api.*`, its tests and existing API fixture/seed helpers | Start an empty local instance and prove both tenants expose fixture inventory and gallery data. Fail on seed/start/readiness errors and exercise teardown. | 100–250 lines |
| 08-2j export wiring | `.github/workflows/ci.yml`, shared export entry point in `tools/` and its tests. Land the shared entry point first and split workflow consumers by job if needed. | Use the bootstrap and 08-2i inventory generator for the S1/scan path, three source-mapped exclusion exports, Playwright and app axe exports. Preserve each job's dist path and profile isolation. Fail on missing or mismatched inventory. | 100–300 lines per PR |
| 08-2j visual export wiring | `scripts/visual.sh` and shared entry-point integration tests in `tools/` | Invoke the same fixture-backed entry point inside the pinned visual container for the clean Cotijuba export. Assert seeded inventory is present before Expo and fixture failures stop the run before Playwright. Preserve `apps/app/dist` and compare mode. | 80–250 lines |
| 08-2e route ownership | Localized Places routes, static params and metadata, `apps/app/e2e/no-js.spec.ts` | Generate routes and metadata from the validated inventory. Prove single ownership and the API-only slug, gallery and empty-gallery assertions above. Extract independently testable metadata helpers first if needed. | About 300 lines |

At the 08-2e head attach clean-runner logs for `cotijuba-web`, `serra-web`
and `flagship` showing seed/readiness, inventory generation, export and the
existing exclusion and browser smoke results, plus green S1, Playwright and
app axe export paths. Attach the visual job run at the exact 08-2e head
showing fixture startup, inventory validation, the clean Cotijuba export
and Playwright reaching screenshot comparison. Record the comparison result
and obtain owner acceptance for any changed baselines. Run the no-JS
assertions against the cutover output.
CI obtains all required data from the local fixture API without deploy access.

### Deliberate-failure gate boundaries

Land the 08-8ci Playwright proof before the first Phase 08 feature PR. Use a Phase 06 placeholder through the
composed app, with a test-only fixture loader using 08-8a. Exercise a stalled
request and recovery. Capture a red CI run with a planted timeout or missing
retry control and a green run with the working flow. A missing assertion
result, skipped case or failed deadline fails the job, and reports upload on
failure. The Playwright PR owns `apps/app/e2e/`, `tools/` and
`.github/workflows/ci.yml`, including the placeholder probe and report
checks. Target about 300 lines and split shared setup with its tests first
if needed. The Android track has its own prerequisites and cadence below.

Every screen PR adds that screen's focused Playwright assertion and
records its run at the PR head. For a data screen inject a slow or
unreachable API response and assert visible error and retry in under five
seconds, then restore the fixture response and prove recovery. Exercise
unavailability for surfaces without a feed or with missing tiles. Keep the
screen, its component test and focused CI case together. Split schedule list
from route detail and trail list from trail detail as needed. Put shared
helpers with their own tests in earlier units to stay near 300 lines.
Record each screen's Android assertions as pending until they run on the
approved cadence. The later evidence units add complete offline, stale and
expiry journeys.

### Android activation boundaries

Activation is pending owner decision under the [Phase 05 deferral](../../pipeline/simulators.md#phase-05-outcome-deferred).
Recommend Option B with a runner-built Android app. Agree the S13 acceptance
criterion before measurement and record the decision, evidence and approved
cadence with the prototype results. Use release-candidate runs for Phase 08
acceptance and nightly runs if the owner selects that cadence. Scheduled
Android runs are outside the per-PR gate. The owner may instead select the
EAS binary route, which requires `EXPO_TOKEN` and `eas init`. That route
still needs clean-runner install and S13 evidence before 08-8m.

| Unit | Files or surfaces | Test boundary | Budget |
| --- | --- | --- | --- |
| 08-8n runner binary | Proposed `tools/android-ci-build.*`, its tests and a dedicated manually dispatched workflow in `.github/workflows/` | On clean Linux, compose flagship, run Expo prebuild and Gradle, and produce an installable APK with its commit SHA. Prove missing or failed output stops the job. | 100–300 lines |
| 08-8n emulator and S13 | Same workflow, emulator/install tooling in `tools/` and `.maestro/android-launch.yaml` | Install the APK on the KVM emulator, boot the composed app and run the launch smoke about 20 times. Capture passes, failures and minutes per run. Fail on a missing APK or unusable emulator. Record S13 against the agreed criterion. | 100–300 lines |
| 08-8m Maestro proof | `.maestro/`, `tools/` and the Android workflow | Reuse the proven binary and emulator path for the 08-8a placeholder. Demonstrate the planted failure and normal recovery, with reports on failure and missing/skipped assertions failing the job. Record the proof SHAs and run IDs. | About 300 lines |

### Freshness boundaries

| 08-9 unit | Files | Red tests first | Budget |
| --- | --- | --- | --- |
| Config | `packages/widget-sdk/src/destination.ts` and config tests, `destinations/{cotijuba,serra}/destination.ts`, `tools/compose/{compose.mjs,compose.test.ts}`, profile goldens and active-destination config wiring | Reject missing, zero, negative and fractional thresholds for enabled widgets. Compose distinct values for two widgets in one profile and different values for Places in Cotijuba and Serra. Verify flagship preserves both Places values when switching destinations. | 100–280 lines |
| Dataset metadata and snapshots | Shared schema in `C/`, snapshot validation in `packages/core/src/public-snapshot.ts`, then one producer/endpoint PR each with contracts, fixtures, route tests and generated artifacts for changed operations | Dataset source and checked-at validate independently, survive an empty result and round-trip unchanged through snapshots even when record timestamps and cache age differ. Exercise missing and invalid dataset metadata. Wire changes follow the endpoint boundary above and preserve strict clients via opt-in where needed. | About 300 lines each |
| Display and widget integration | Shared freshness helper in `packages/ui/src/` with tests, then one widget PR each in `W/<id>/` with component tests and catalogs | At the same dataset age, two configured thresholds produce different indicators. Test just below and at threshold, and assert dataset source and checked-at separately from record source and checked-at, cache age and validity. | 80–250 lines each |

### Tide status prerequisite

08-4p consists of two PRs. The storage/ingest PR targets about 300 lines across
`packages/db/drizzle/`, `packages/db/src/schema/transport.ts` and
`packages/db/src/repository.ts`, `API/ingest/job.ts`,
`apps/api/test/ingest-job.test.ts` and repository/shared
`parity-cases.test-helper.ts` tests. Require `stationId` on failure writes
and pass the dispatched station at both job call sites in this PR.
Drive invalid provider output and a failed provider request through the job
and assert the persisted failure for the dispatched station, with the other
station unaffected. Run job tests and workspace typecheck on this PR. Migrate to destination/source/station,
update success and failure writes together, and discard legacy derived status
whose station is ambiguous. Keep observation history. Replay the red-first
two-station case in node:sqlite and workerd D1, including tenant isolation and
a writer retry. The HTTP PR targets 120–250 lines in `API/routes/v1/tides.ts`,
`API/tides.ts` and `apps/api/test/tides-route.test.ts`. Match source and
station for the selected observation and diagnostics. Without a known station,
show generic unavailability without borrowing another station's status or
last-good timestamp. Review storage and HTTP as bounded stacked changes and land them together in one compatible revision. Deploy the matching schema and API in an owner-controlled rollout before enabling the tide widget against that environment. The owner applies remote tide and trail migrations after local upgrade
and parity evidence and recorded authorization under approval-list items 1
and 11 and D-27.

### Screen evidence units

Each row below owns three evidence PRs before 08-8b, after its snapshot and
08-9 rendering units. Extend the stories and focused failure cases already
present from the screen PRs. Add only that widget's remaining stories (`W/<id>/src/*.stories.tsx`,
80–180 lines), web journeys (`apps/app/e2e/phase08-<id>.spec.ts`, 100–250
lines), and Android flows (`.maestro/phase08-<id>*.yaml`, 80–240 lines).
Split list/detail flows if they exceed budget. Use 08-8ci on web and 08-8m on Android with shared fixtures.
Android flows depend on 08-8m and carry pending status until an approved
nightly or release-candidate run covers the screen. Stories cover loading, success, empty, unavailable,
error/retry, offline and stale as applicable. Each platform flow seeds and
reopens each listed screen offline, checks usable cached content plus stale
label and original fetched/checked timestamps, and proves cold offline or
expired states where applicable. For each data screen prove slow/unreachable
error and retry under five seconds and successful recovery. Surfaces with
no feed or tiles use their explicit unavailable state.

| Unit | Widget | Screen assertions on web and Android |
| --- | --- | --- |
| 08-8p | Places | Directory, detail and map/fallback actions; cached API-only place detail retains provenance |
| 08-8t | Transport | Next card, schedule list and route detail; stale schedules labeled, expired next suppressed |
| 08-8w | Tides | Curve and weather card; expired curve suppressed, unavailable weather preserved |
| 08-8s | Local services | Directory; cached provenance and safe synthetic call intent |
| 08-8r | Trails | List and detail; cached line and elevation survive tile loss |
| 08-8g | Guides | Directory; cached synthetic label and record provenance |

08-8b requires all six evidence units and their reports. Reuse shared launch
and assertion helpers from 08-8ci and 08-8m and cap the aggregation PR at 150 lines.

## Order of work

1. Confirm Phase 06's merged SDK, composition, list of dependencies and exclusion harness, plus the Phase 02–05 build and test prerequisites. Verify native and preview availability separately. Use the Phase 07 client and current tenant contracts as baseline.
2. Land 08-0, 08-8a and the 08-8ci Playwright placeholder proof before the first feature PR. Schedule 08-8n and then 08-8m when the owner authorizes Android activation. Run 08-1a before the decision and contract in 08-1d, then implement the chosen mode in 08-1b and 08-1c. Either mode satisfies the Places and Trails adapter dependencies when implemented and tested. A recorded fallback can unblock implementation while native build access is pending. Android acceptance still needs a running build.
3. Use synthetic contract fixtures from the first read PRs. Land both tide status prerequisite PRs before 08-4a and trail storage before 08-7a. Complete the named snapshot and freshness units before their screen evidence PRs.
4. Collect all screen reports in 08-8b, then finish exclusion and handoff. Reuse Phase 06 isolated compose/export runs, manifest and source-map evidence. A deployed destination preview requires recorded authorization. Attach local evidence and mark the preview gate pending until the authorized run.
5. On each implementation PR supply the story matrix, red and green output, contract/config/offline README updates and applicable profile evidence. D-24 requires fresh independent senior approvals at the exact head, green CI against current main, CLEAN merge state and no unresolved threads. HARD PRs run the required review cycle. D-25 lifts only the named condition for an eligible item. No test or gate is weakened to obtain a green result.

## Tests that prove each exit criterion

| Exit criterion | Evidence required |
| --- | --- |
| All five verticals across six widgets usable on web and Android with stories, tests and docs | Two web profiles and flagship Android Playwright/Maestro journeys, Storybook state matrix, README links, and fixture provenance. Exercise search/detail/photos/share/maps, next boat and route detail, tide curve and unavailable weather, intercepted call intent, Serra trail/elevation and guides. iOS journeys when 04b provides the route. |
| S6 closed | Android and iOS dev-build offline-region evidence, or decision record and static-map/deep-link fallback journeys. |
| No fabricated or misleading data | Truncated/expired tide series shows unavailable with no curve. No service today shows explicit empty state, with any next-service date separately labeled. Corrupt or missing source stays unavailable. |
| Next departure correct | Server property/edge tests at 21:00 local and destination date rollover, weekday masks, inclusive validity and exception boundaries. Widget tests assert the supplied local date/time and expiry display. |
| Offline after first visit | Run 08-8p/t/w/s/r/g in Chromium offline and Android airplane mode after successful seed. Require evidence per listed screen, including stale labels, original timestamps, expiry suppression and usable cold-offline states. |
| Deliberate failure under five seconds | Record the 08-8ci and 08-8m placeholder proofs, each screen PR’s focused web assertion and each screen’s Android assertion from an approved cadence run. Force unreachable/slow API on data screens, assert visible error and retry before the deadline and recovery after retry. Inject one endpoint 5xx and prove adjacent widgets work. Record red gate run and normal green run IDs and logs. |
| Three-profile exclusion | Compose/export per profile with manifests, routes, sentinels and source-map checks. Direct excluded URLs show branded 404 in destination builds. Test active destination in flagship and defeat a runtime flag for unavailable widgets. Prove deliberate sentinel sabotage fails. |
| Provenance visible | 08-9 asserts dataset and record source and checked-at separately, including an empty dataset and distinct next-departure and route-detail fixture timestamps. Assert validity and cache time separately. Verify composed thresholds drive different stale outcomes. Missing or corrupt provenance yields an explicit unavailable state. |
| No third-party client key | Scan exported bundles/source maps with existing secret guardrails and verify provider access stays server-side. Quote redacted artifact evidence. |
| Six locales | Existing key parity plus compose tests, plural and interpolation checks, and stories showing visible editorial fallback markers. |
| D-05 evidence | 08-1a links the S6 artifact from D-05 and verifies the linked worksheet covers pilot requests/bytes, free quota and measured or bounded tile cost, including the selected fallback cost when used. Unknown prices stay unknown. Preserve the decision status. |

## Risks and the riskiest step

- S6 may fail on native New Architecture or with permitted offline tiles. Use the approved pilot map constraints and record the static fallback before map-dependent acceptance. No bulk offline downloads from the public OSM tile server.
- Cache isolation and expiry are visitor-facing correctness issues. Test tenant switches, version rollover and stale time-sensitive responses. HTML/shell caching must preserve existing isolation headers. Web SQLite stays out of this phase.
- Weather ingestion and some public reads are absent from the merged operations. Use labeled fixture evidence and an explicit weather disposition. If live weather is accepted into scope, plan separate bounded schema/ingestion, read-contract and rendering units with red-first tests and approvals.
- Approval or build blockers may leave Android, previews or visual sign-off pending. Keep the evidence requirements visible and record the blocker rather than interpreting a local check as phase acceptance.
- Roll back a widget via manifest removal and recomposition. A runtime flag only hides a compiled widget. Keep additive public contracts compatible with earlier clients and invalidate unsafe snapshot versions explicitly.

## Rejected options

- Fresh-looking tide fallback from expired data, client next-boat calculations or arbitrary provider requests from widgets.
- Runtime visibility as proof of export exclusion, and parallel place implementations that drift at the existing public URL.
- Caching editor responses, storing visitor location or telemetry, web SQLite, copying legacy contacts/media and bundling unapproved tile or tide datasets.

## Human items

- Record the Android prototype-or-defer decision. Authorize the recommended
  $0 runner build, or provision `EXPO_TOKEN` and run `eas init` for the EAS
  binary route. Agree the S13 acceptance criterion and cadence, record
  activation after reviewing the measurement, and approve the RC real-device
  smoke list. Until activation and a covering run, Android stays pending.

- Obtain recorded owner authorization for staging or production deploys and cloud resources, including Workers, D1, R2, Access, backups or provider account linkage (items 2, 3, 5 and 11 as applicable). Production writes/migrations, tenant/auth changes, store publication, DNS, legacy production actions and repository visibility changes remain owner actions under items 1, 3, 4, 6, 8 and 10.
- Owner approval is required for real provider keys, paid APIs or tiles, payment-method services and native build spend beyond free-tier limits (items 2 and 5). Keep key values server-side in environment variables.
- The owner accepts new visual baselines and records unresolved visual judgment. D-25 does not grant visual approval. Dependency changes need the owner or a qualifying D-25(b) review. Governance edits and check/test changes follow D-24 and items 7, 9 and 12.
- Escalate any telemetry or personal-data collection (item 13). Real natural-person contacts require consent provenance and an unpublish, rebuild and cache-purge path under the approval list. Defer them to Phase 09. Record unresolved owner items in `docs/human-todo.md` during implementation.

## Source record

Phase scope and demo use `planning/src/phases/phase-08.md`, `docs/roadmap.md` and `SPEC.md`. Governance uses `planning/decisions.md`, `AGENTS.md` and `docs/security/APPROVAL-LIST.md`. Packet shape follows `docs/features/_template/` and `docs/features/phase-07-api/{intent,spec,plan}.md`. The branch-only and merged implementation baselines are identified in [spec.md](spec.md).
