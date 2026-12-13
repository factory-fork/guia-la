# Plan: Phase 09 selective migration and field pilot

[Intent](intent.md) · [Spec](spec.md) · [Phase 09 task list](../../../planning/src/phases/phase-09.md#L61)

## Files that change

Paths in the table are proposed implementation targets. Evidence-only milestones have no code PR. Each PR targets at most about 300 changed lines, including tests and locale catalogs. Split any larger row into independently reviewable PRs with working entry points and repeat the same limit for each member of a series.

| Unit | Depends on | Files | Red tests first or evidence gate | Main risk | Review |
| --- | --- | --- | --- | --- | --- |
| 09-0 Prerequisite audit | Phase 01, merged Phase 07, Phase 06 branch and Phase 08 packet | `docs/content/pilot-readiness.md` | Evidence audit of mounted operations, device builds, composed profiles and staging setup. Record each missing capability and owning unit. | Treating branch plans as working staging | Non-hard |
| 09-1 Verification matrix | Phase 01 | `docs/content/verification-matrix.md`, `tools/import/verification*` | Reject absent verdict or evidence, unknown rights, duplicate candidates and count mismatches using synthetic input. Editors verify coordinates and routes. | Unverified claims or restricted fields reaching a report | HARD |
| 09-2 D-11 rights | Partial 09-1 | Owner record in `planning/decisions.md`, ADR and `docs/legacy/rights-matrix.md` | Owner decision, source-specific citable keep/ask/drop rulings and media redistribution scope. | Assuming MIT covers content | Human governance PR |
| 09-3 Backup/export | 09-1, cleared export scope | Owner-held backup receipt, encrypted export and count/checksum manifest | Backup precedes export. Use the [same-snapshot procedure](#owner-export-reconciliation). Record aggregate counts in the extraction matrix. Account for legitimate visibility deltas and reconcile manifest-to-export discrepancies before apply. | Exposure or hidden rows mistaken for missing data | Human, no PR |
| 09-4a Dry-run/refusals | 09-1, 09-2, 09-3 for real inputs | `tools/import/{map,dry-run}*` and tests | Mixed batch refuses missing source/check date, future dates, invalid windows and personal fields, reports valid siblings and leaves state unchanged. | Invalid data admitted or report leaks fields | HARD |
| 09-4b Mapping/journal | 09-4a, Phase 07 repository and parity | `packages/db/src/`, `packages/db/drizzle/`, parity cases | Scoped mapping rejects cross-tenant identities and duplicate mappings. Failed atomic group leaves neither content nor orphan journal. | Unrecoverable partial writes | HARD |
| 09-4c Approved apply | 09-4b | `tools/import/apply*`, repository tests | Reject missing approval, manifest/diff/version drift, production binding and foreign destination. Retry after interruption without duplicate writes. | Applying the wrong target or a stale approval | HARD |
| 09-4d Reverse | 09-4c | `tools/import/reverse*`, repository/parity tests | Restore prior fields and remove only batch inserts; repeat safely. Refuse newer edits or dependent changes. Compare canonical bytes/counts. | Rollback erases later editorial work | HARD |
| 09-6a Editorial readiness series | 09-0, Phase 07, recorded owner attribution decision or approved requirement revision | `apps/api/src/routes/v1/admin/`, `packages/db/src/`, authenticated editor UI, catalogs, focused tests | Implement missing publish/verify, correction queue and moderation actions in separate PRs as needed. Red for each missing action, denied foreign writes, unreasoned deletion, unpublished visibility or translation status drift. Verify boat correction audit evidence against the approved requirement. | Missing console or unintended auth expansion | HARD |
| 09-5 Staging batches | 09-0, 09-2, 09-3, 09-4d, 09-6a, applicable Phase 08 verticals and owner-ready staging | `docs/content/import-records.md`, protected batch reports and staging logs | Capture pre-batch export, diff, recorded approval, post-apply counts, editor review, public spot-check, A/B and anonymous suites. Exercise honest empty. | A fixture or draft is mistaken for published content | Human apply; non-hard evidence PR |
| 09-6b Freshness and translation series | 09-6a, 09-5 for live evidence | `apps/api/src/ingest/`, editor UI and catalogs, `docs/content/{editorial-checklist,freshness-slas}.md` | Clock-driven stale boat/place and missed tide ingest alerts, station-isolated status, alert test-fire and visible untranslated fallback. Record unaided editor cycle and queue disposition. | Alert silence or false freshness | HARD |
| 09-6c Tide source and ingest series | 09-0, 09-2, owner source clearance and Phase 08 tide vertical | `apps/api/src/ingest/`, scoped fixtures/tests; source disposition in content docs | Refuse uncovered dates and mismatched source/station; stale or failed fetch stays honest. Verify freshly sourced staging window against approved station and local day. | Wrong station, licence or unsupported ingestion shape | HARD |
| 09-7a Consent workflow docs | 09-5, owner-approved handling | `docs/content/consent-and-withdrawal.md` and restricted consent records | Human walkthrough of fresh permissions, separate photo rights and withdrawal evidence. | Treating a legacy number as publishable | Non-hard docs; human collection |
| 09-7b Consent and takedown series | 09-6a, 09-7a, Phase 08 services | Approved editor/media path, repository, localized UI and public snapshot/rebuild/purge tests as needed | Reject publication without flags, natural-person provenance or media rights. The withdrawal drill must prove deletion of the withdrawn record and its snapshots from storage, and removal from the public API, rebuilt static outputs and caches after invalidation. | Revoked content remains public in derived views | HARD |
| 09-9a Route inventory | 09-5 | `docs/web/legacy-redirects.md` | Audit all legacy PT routes and aliases, locale targets, unresolved IDs and routes with no equivalent. | Broken old links or blanket redirects | Non-hard |
| 09-9b Metadata and QR series | 09-9a, cleared category artwork, Phase 08 Places | `apps/app/` metadata/catalogs and web tests; approved artwork and QR preview evidence | Parse raw HTML per locale for category OG art, canonical and search tags. Check QR and preview redirect reachability to published places. | Wrong locale, artwork rights or unpublished detail exposure | HARD |
| 09-8a Field pilot | 09-6b/c, 09-7a/b, 09-9b, editor rehearsal and participant consent | `docs/content/field-pilot.md`; protected feedback and redacted device matrix | Capture all seven journeys and same-day triage, including actual Android 3G, ferry offline, GPS, readability and WhatsApp. | Lab smoke substituted for field evidence | Human fieldwork; non-hard evidence PR |
| 09-8b Fixes series | 09-8a | Affected widget, API or localized UI and focused tests, separately scoped per defect | Reproduce each behavior defect red, then green. Re-run every blocking journey on the affected field surface. | Widget regressions or accepting incomplete journeys | HARD for behavior; docs-only evidence non-hard |
| 09-10a Rollback rehearsal | 09-4d, 09-5, 09-8a/b and 09-9b | `docs/content/rollback-rehearsal.md`, protected drill evidence | Approved staging drill records pre/post state, scope, bytes/counts, snapshot rebuild, cache invalidation and anonymous/A/B replay. | DB restored while public views remain wrong | Human drill; non-hard evidence PR |
| 09-10b Status and readout | 09-8a/b, 09-9a/b, 09-10a | Localized accuracy status page in `apps/app/`, `docs/content/pilot-readout.md` | Red for stale or unavailable content reported as verified or private fields exposed. Owner signs go/no-go with linked gate evidence and Phase 10 handoff. | Public status overstates accuracy or pilot readiness | HARD for page; separate non-hard readout |

## Order of work

1. Audit readiness and start verification with editors. Use the Phase 01 inventory as the allowlist, subject to owner rights rulings. Confirm Phase 06 profile and exclusion gates and Phase 08 mounted reads. Reuse Phase 07 routes and identify missing console, correction, consent and rebuild capabilities in 09-0. Begin synthetic-only import development while rights and export work proceeds.
2. Land verification and refusal gates before write paths. Build mapping and journal, approved apply and reverse in order. Close the readiness gaps required for editorial review before staging import. Verify exact target bindings and approve each batch after its dry-run. Keep import results in restricted storage and publish reviewed content through the editorial flow.
3. Run the editorial routine, source and verify tides, re-collect approved contacts and photos, and prepare route/metadata/QR evidence. Rehearse editor and anonymous journeys in staging before the pilot. The editor rehearsal waits for 09-6a and the recorded owner attribution decision or approved requirement revision. Check the boat correction and the approved audit evidence under that decision. A source that remains unavailable leaves the real-tide journey open.
4. Run the field matrix, fix and rerun blocking journeys, rehearse rollback on an approved staging batch, and assemble the owner-signed Phase 10 handoff. Include the verification-matrix export, approvals and retained reverse maps, configured SLA sheet and first month of digest history, field-fix status, deferred iOS checks, upstream dispositions and editor capacity.
5. Apply D-15 red-first commits and quote failing and green runs. Preserve workspace, locale, privacy, route, exclusion and parity checks. Test with synthetic data and no provider credentials in CI. HARD PRs run the prescribed full review cycle. Any auto-merge follows D-24 at the exact reviewed head, with two independent senior families, green CI against current main, clean merge state, resolved threads and merge record. D-25 lifts only its named condition with all remaining gates intact. Human stop-list items remain owner decisions. [AGENTS.md](../../../AGENTS.md) · [Decision register](../../../planning/decisions.md#d-24-auto-merge-policy)

## Owner export reconciliation

For 09-3, the owner follows the [legacy export runbook](../../runbooks/legacy-export.md#step-3--count-admin-and-anonymous-rows-on-one-snapshot). After the backup gate, collect admin and anonymous counts and copy the approved candidate rows in one read-only snapshot. Reconcile visibility and export-scope deltas and match candidate, CSV and manifest counts before any real-input dry-run. Keep the export and detailed manifest in encrypted owner custody; record only aggregate reconciliation evidence in the extraction matrix.

## Tests that prove each exit criterion

| Acceptance criterion | Required evidence |
| --- | --- |
| Backup, export and count manifest | Owner backup-before-export attestation, encrypted out-of-repo custody and same-snapshot admin, visible and candidate counts reconciled to CSV counts and manifest checksums. |
| Verified provenance and refusals | Scoped check of every imported row's source, check date, correction contact and licence. Demonstrate mixed batch with missing check date refused while valid siblings apply. Quote red/green and sanitized refusal report. |
| No legacy personal content; fresh consent | Allowlist and synthetic personal-data scanner red/green; restricted editor permissions and withdrawal drill. Verify deletion of the withdrawn record and its snapshots in storage. Inspect public API, static output and caches for disclosure or revoked records. |
| D-11 before third-party use | Link owner rights decision and recorded per-source clearance dated before the relevant batch or ingest. |
| Unaided editorial operation and alerts | One editor verifies, corrects and publishes unaided. Capture applied and rejected corrections, reasons, anonymous visibility timing, alert test-fire and a redacted activity excerpt confirming the boat correction met the approved attribution requirement. |
| Operating translation review | Evidence of reviewed/triaged `machineTranslated` items, a corrected or cleared item, visible untranslated fallback and six-locale key parity. |
| Pilot device matrix and core journeys | Staging web and low-end Android (2 GB class) on 3G, mid-range Android on Wi-Fi and 3G, and iPhone spot check per protocol. Record time-to-usable, readability, near-pier GPS and WhatsApp preview. Offline after first visit shows cached schedules/tides with fetched-at and stale indicators. Record any unperformed iOS check with owner disposition. |
| Tenant A/B, anonymous and honest empty | Quote suites at the candidate revision. Test anonymous published reads without credentials, no draft/cache leaks, cross-destination reads/writes denied, both tenants unchanged on denied write and a genuine empty category. |
| Legacy 301 coverage | Compare audited PT-route inventory to proposed map, mark unmatched routes and test canonical localized destinations and old ID resolution. Capture per-category OG and QR preview proof. |
| Rollback and retained export | Backup/export-before-apply receipt and before/apply/after evidence for reversing inserts and restoring updates, exact scoped state and canonical bytes/row counts, public cache/snapshot checks and tenant isolation. |

## Risks and the riskiest step

The riskiest step is the first approved apply and publish. Reconcile the owner manifest, stage an independently reversible small batch and inspect publish eligibility and actual public artifacts. Stop on any destination, approval or manifest mismatch. A failed scoped reversal goes to the owner with the journal intact and the pre-batch backup reference.

Unknown rights or inaccurate data can shrink the pilot catalogue. Re-collect at source or leave honest gaps. Track coverage before scheduling fieldwork so missing boats, contacts or tides surface as blockers. Track editor capacity with the actual digest and correction queue. Record weather, device or network gaps as unperformed evidence. Require re-runs after behavior fixes, and retain an explicit no-go for any condition in the phase progression gate. [Phase 09 risks](../../../planning/src/phases/phase-09.md#L212)

## Rejected options

- Wholesale table or media migration, direct legacy connections, and copying data to git as fixtures.
- Publishing expired tides or schedules or using fixture rows to simulate a populated staging journey.
- Raw cross-tenant D1 writes, direct database edits to handle corrections, and rollback by deleting records without checking ownership or intervening updates.
- Production redirect activation or promotion during the pilot. Phase 10 owns rollout.

## Human items

- **Legacy production and rights (items 2 and 8).** Owner-only legacy production access, backup/PITR, read-only export, count manifest and custody of the service key and data. D-12 rotation or explicit deferral. Record D-11 and the rights-matrix ruling before importing any legacy content. Secure permission for datasets, artwork and other media, with attribution and redistribution scope.
- **Cloud, credentials, spending and live operations (items 1–5, 8 and 11 as applicable).** Recorded owner authorization for any staging deploy, Worker, D1, R2, Access app, backup or restore, remote migration, resource creation/deletion and each staging apply or reversal. Ask before any real provider key or provider activation involving credentials, paid API, paid tile plan, account/payment method or paid build. Keep keys in server-side environment variables. Any real production data handling is human-gated. Production writes, tenancy/auth changes and store publication require their own approval and are outside this packet's planned execution.
- **Editor attribution (item 13).** D-17 approves audit retention only. Require a recorded owner decision approving the form of editor attribution before 09-6a and the boat-correction rehearsal. If the owner declines identity storage, require an owner-approved revision covering both requirements before either gate can pass. [D-17](../../../planning/decisions.md#d-17--audit-log-identity-and-retention) · [Approval list](../../security/APPROVAL-LIST.md#L22)
- **Personal data and field consent (item 13).** Owner-approved consent, collection, access and retention terms before recruiting real pilot users or handling optional contact data, quotes, photos or recordings. Approved human editors obtain business-contact and photo permission and run withdrawals. Any new telemetry needs separate approval. Public evidence is redacted. The owner approves any new visual baseline per the visual procedure and signs the go/no-go. [Visual procedure](../../../tools/visual-check/README.md) · [Approval list](../../security/APPROVAL-LIST.md)
- **Governance and rollout.** Keep check/test changes and other stop-list actions behind applicable approval. DNS, domain changes, repository visibility and production release remain separate owner actions. Record unresolved human items in `docs/human-todo.md` during execution. [D-24 and D-25](../../../planning/decisions.md#d-24-auto-merge-policy)

## phase-09.md line → unit → evidence

| [phase-09.md](../../../planning/src/phases/phase-09.md) line | Unit | Evidence |
| --- | --- | --- |
| 9–10, 17–27 | 09-0, 09-5, 09-8a/b, 09-10b | Readiness audit, populated staging preview, final rights/public/pilot/isolation evidence |
| 37–47, 53–59 | 09-1/2/3, 09-4a, 09-6c, 09-7a/b | Source verdicts, permissions, manifest and drop/re-collect reasons |
| 65 · task 1 | 09-1 | Per-candidate verification and rights matrix |
| 66 · task 2 | 09-2 | Owner D-11 decision and redistribution rulings |
| 67 · task 3 | 09-3 | Backup receipt, encrypted export custody and same-snapshot count reconciliation |
| 68 · task 4 | 09-4a/b/c/d | Default dry-run, mapping, refusal demo, authorized idempotent apply and reversal |
| 69 · task 5 | 09-5 | Approved staging batches, spot checks and anonymous/A/B regression runs |
| 70 · task 6 | 09-6a/b/c | Editor cycle, freshness digest/test-fire and translation review |
| 71 · task 7 | 09-7a/b | Re-collected permissions, exclusion of legacy personal data and withdrawal drill proving storage deletion and public removal |
| 72 · task 8 | 09-8a/b | Field device/condition matrix, triage, red/green fixes and reruns |
| 73 · task 9 | 09-9a/b | Route inventory, category OG, search tags and QR link verification |
| 74 · task 10 | 09-10a/b | Accuracy status, staging rollback, go/no-go report |
| 80–115, 193–195 | 09-1, 09-3, 09-4a/b/c/d, 09-5, 09-7a/b | Stored-record and snapshot deletion with public removal, manifest/diff/approval, no-write dry-run, missing/future checked date demo, cross-destination and no-approval refusal, personal-data scan and canonical byte-count recovery |
| 117–143 | 09-2, 09-5, 09-6a/b/c, 09-7a/b, 09-8a/b, 09-9a/b, 09-10b | Correction queue, logged dispositions, SLA evidence and linked deliverables |
| 145–178 | 09-5, 09-6a/b/c, 09-7a/b, 09-8a/b, 09-9b | Owner attribution decision or approved requirement revision, boat-correction audit evidence, editor and anonymous staging rehearsal, field device checklist, recordings where approved and triage log |
| 201 · exit | 09-3 | Owner backup/export chronology, encrypted custody and same-snapshot admin/visible/candidate counts reconciled with CSV counts and manifest checksums |
| 202 · exit | 09-1, 09-4a, 09-5 | Mandatory provenance audit and explicit refusals |
| 203 · exit | 09-4a, 09-5, 09-7a/b | Legacy exclusions, consent artifacts, publication checks and withdrawal storage/public evidence |
| 204 · exit | 09-2, 09-5, 09-6c | D-11 record before approved third-party import or ingest |
| 205 · exit | 09-6a/b | Unaided verify/correct/publish and alert test-fire |
| 206 · exit | 09-6b | Translation queue and visible fallback evidence |
| 207 · exit | 09-8a/b | Core field journey passes, 3G and stale offline proof |
| 208 · exit | 09-5, 09-8b, 09-10a | Tenant A/B and anonymous suites, honest empty staging evidence |
| 209 · exit | 09-9a/b | All equivalent legacy PT routes mapped and checked |
| 210 · exit | 09-4d, 09-10a | Staging reverse drill and retained export-before-import receipt |
| 212, 237–254 | 09-10b | Signed no-go/go with each blocking condition checked, evidence links, first month of digests and unresolved items |
