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
| 08-0 Gates | Phase 06 landing, Phase 05 harness | `tools/`, CI workflows, phase evidence harness | Missing locale and forbidden import fail; broken journey fails with a named assertion | False-green jobs | HARD |
| 08-1a S6 and map contract | 08-0, authorized native route or fallback decision | `packages/map/`, proposed `docs/spikes/S6.md` | Contract rejects invalid geometry; fallback exposes map actions | Native support, tile rights | HARD |
| 08-1b Web map | 08-1a outcome | `packages/map/` web adapter and stories | Marker selection; tile failure retains usable controls | Attribution and export | HARD |
| 08-1c Native map | 08-1a outcome | `packages/map/` native adapter, SDK/manifest config where needed, S6 evidence | Offline region or recorded fallback renders with network disabled | Native build and offline pack behavior | HARD |
| 08-2a Places list | 08-0 | W places, generated client adapter usage, place fixtures | Correct slug, search, typed category, empty and partial results | Scope and paging | HARD |
| 08-2b Places detail | 08-2a | W places detail/actions and existing localized places routes | Missing photo, source, safe public share URL, legacy route cutover and OG | Broken deep links | HARD |
| 08-2c Places map | 08-2b, 08-1b/c | W places map and manifest | List survives unavailable basemap; marker opens detail | Permission and bundle drift | HARD |
| 08-3a Boat schedule reads | 08-0 | C, API boats, generated client, schedule fixtures | Published-only tenant isolation, route bounds, validity and source shape | Cross-tenant or false completeness | HARD |
| 08-3b Transport screens | 08-3a | W transport | Next departure at local day boundary, no service today, invalid and expired answers, route detail | Wrong travel advice | HARD |
| 08-4a Tides | 08-0 | W tides, tide fixtures | Series ending mid-month, expiry after midnight, failed-fetch status, source/validity | Reviving expired predictions | HARD |
| 08-4b Weather card | 08-4a | W tides weather card, stories and catalogs | Missing feed gives localized unavailable state with no values | Implying live coverage | HARD |
| 08-5a Services reads | 08-0 | C, API service reads, generated client, service fixtures | Draft, wrong tenant, missing consent and unpublished contact excluded as applicable | Contact disclosure | HARD |
| 08-5b Services screen | 08-5a | W local-services | No call action without public contact; safe synthetic intent; source shown | Unintended calls | HARD |
| 08-6a Snapshot core | 08-2a, 08-3b, 08-4a | Proposed shared snapshot module in `packages/core/` or app adapter as existing boundaries permit | Version, tenant/locale isolation, invalid and partial writes, boat/tide expiry | Stale answers reused | HARD |
| 08-6b Web offline | 08-6a | App shell, Workbox registration and web storage adapter | Warm load offline, cold load bounded, no admin cache entries | Shell and snapshot versions diverge | HARD |
| 08-6c Native offline | 08-6a | App native storage adapter and emulator flows | Airplane mode after restart; malformed cache isolated | Device persistence | HARD |
| 08-7a Trails read | 08-0 | C, API trail reads, client, Serra geometry fixtures | Tenant scope, malformed geometry and unpublished rows | Invalid geometry or scope leak | HARD |
| 08-7b Trails screen | 08-7a, 08-1b/c, 08-6b/c | W trails, Serra manifest and stories | Elevation and geometry offline with missing tiles | Coupling geometry to tile availability | HARD |
| 08-7c Guides read | 08-0 | C, API guide reads, client, Serra guide fixtures | Published-only Serra scope and public field allowlist | Personal details leaked | HARD |
| 08-7d Guides screen | 08-7c, 08-6b/c | W guides and Serra manifest | Synthetic label, provenance and cache/empty states | Demo mistaken for real directory | HARD |
| 08-8a Shared state gate | 08-0 | `packages/ui/` AsyncState and journey harness | Hung read leaves loading under five seconds; retry can recover | Untested failure path | HARD |
| 08-8b State matrix | 08-8a, 08-6b/c, all screens | Widget stories, web/Android journey tests and deliberate-failure CI | Each screen fails if error/retry or empty state is missing; one 5xx leaves others usable | Incomplete route coverage | HARD |
| 08-9 Freshness | 08-6b/c, 08-7b/d, 08-8b | W, destination config and shared display helper | Dataset and record provenance, threshold edges, cached time retained | False freshness | HARD |
| 08-10 Exclusion | 08-2c, 08-3b, 08-4b, 08-5b, 08-7b/d | `tools/` compose/exclusion harness, three export profiles and deep-link smoke | Inject excluded sentinel; reject omitted routes and runtime attempts to surface them | Exclusions pass on wrong export | HARD |
| 08-11 Docs and handoff | 08-9, 08-10 | W READMEs, widget/onboarding docs and evidence index | Existing docs verifier and evidence audit | Missing rollout evidence | Non-hard |

## Order of work

1. Confirm Phase 06's merged SDK, composition, list of dependencies and exclusion harness, plus the Phase 02–05 build and test prerequisites. Verify native and preview availability separately. Use the Phase 07 client and current tenant contracts as baseline.
2. Land 08-0 and 08-8a before the screens they protect. Start S6 before committing to map dependencies. Split its evidence from platform adapters. Close the spike only with a demonstrated offline region on the required dev builds or a recorded and applied fallback.
3. After the map contract lands, advance independent widget series in parallel where safe. Use synthetic contract fixtures from the first PR. Complete shared offline adapters once places, transport and tides exercise store semantics. Carry the store into services and both Serra widgets in their own units or bounded follow-ups before 08-8b.
4. Run the cross-widget state and freshness pass, then final exclusion/evidence pass. Where a screen already landed, use a bounded snapshot integration follow-up with its own red test before collecting the state matrix. Reuse Phase 06 isolated compose/export runs, manifest and source-map evidence. A deployed destination preview requires recorded authorization. Attach local evidence and mark the preview gate pending until the authorized run.
5. On each implementation PR supply the story matrix, red and green output, contract/config/offline README updates and applicable profile evidence. D-24 requires fresh independent senior approvals at the exact head, green CI against current main, CLEAN merge state and no unresolved threads. HARD PRs run the required review cycle. D-25 lifts only the named condition for an eligible item. No test or gate is weakened to obtain a green result.

## Tests that prove each exit criterion

| Exit criterion | Evidence required |
| --- | --- |
| All five verticals across six widgets usable on web and Android with stories, tests and docs | Two web profiles and flagship Android Playwright/Maestro journeys, Storybook state matrix, README links, and fixture provenance. Exercise search/detail/photos/share/maps, next boat and route detail, tide curve and unavailable weather, intercepted call intent, Serra trail/elevation and guides. iOS journeys when 04b provides the route. |
| S6 closed | Android and iOS dev-build offline-region evidence, or decision record and static-map/deep-link fallback journeys. |
| No fabricated or misleading data | Truncated/expired tide series shows unavailable with no curve. No service today shows explicit empty state, with any next-service date separately labeled. Corrupt or missing source stays unavailable. |
| Next departure correct | Server property/edge tests at 21:00 local and destination date rollover, weekday masks, inclusive validity and exception boundaries. Widget tests assert the supplied local date/time and expiry display. |
| Offline after first visit | Chromium context offline and Android airplane mode after successful seed; assert navigation, cached public content, fetched-at, stale marker and expired-answer suppression. Cold offline and interrupted/refused reads get usable states. |
| Deliberate failure under five seconds | Force unreachable/slow API per widget screen, assert visible error and retry before deadline and recovery after retry. Inject one endpoint 5xx and prove adjacent widgets work. Record red gate run and normal green run IDs and logs. |
| Three-profile exclusion | Compose/export per profile with manifests, routes, sentinels and source-map checks. Direct excluded URLs show branded 404 in destination builds. Test active destination in flagship and defeat a runtime flag for unavailable widgets. Prove deliberate sentinel sabotage fails. |
| Provenance visible | UI assertions for source and checked-at per record and dataset, or upstream fetch time/validity where that is the actual contract. Assert no timestamp is manufactured when provenance is missing. |
| No third-party client key | Scan exported bundles/source maps with existing secret guardrails and verify provider access stays server-side. Quote redacted artifact evidence. |
| Six locales | Existing key parity plus compose tests, plural and interpolation checks, and stories showing visible editorial fallback markers. |
| D-05 evidence | Attach S6 artifact and tile terms, attribution, permitted offline use, measured or bounded cost to the evidence record. Leave unquoted prices unknown and decision status unchanged. |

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

- Obtain recorded owner authorization for staging or production deploys and cloud resources, including Workers, D1, R2, Access, backups or provider account linkage (items 2, 3, 5 and 11 as applicable). Production writes/migrations, tenant/auth changes, store publication, DNS, legacy production actions and repository visibility changes remain owner actions under items 1, 3, 4, 6, 8 and 10.
- Owner approval is required for real provider keys, paid APIs or tiles, payment-method services and native build spend beyond free-tier limits (items 2 and 5). Keep key values server-side in environment variables.
- The owner accepts new visual baselines and records unresolved visual judgment. D-25 does not grant visual approval. Dependency changes need the owner or a qualifying D-25(b) review. Governance edits and check/test changes follow D-24 and items 7, 9 and 12.
- Escalate any telemetry or personal-data collection (item 13). Real natural-person contacts require consent provenance and an unpublish, rebuild and cache-purge path under the approval list. Defer them to Phase 09. Record unresolved owner items in `docs/human-todo.md` during implementation.

## Source record

Phase scope and demo use `planning/src/phases/phase-08.md`, `docs/roadmap.md` and `SPEC.md`. Governance uses `planning/decisions.md`, `AGENTS.md` and `docs/security/APPROVAL-LIST.md`. Packet shape follows `docs/features/_template/` and `docs/features/phase-07-api/{intent,spec,plan}.md`. The branch-only and merged implementation baselines are identified in [spec.md](spec.md).
