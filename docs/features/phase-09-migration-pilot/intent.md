# Intent: Phase 09 selective migration and field pilot

## Problem

Fixtures prove the flows, but they cannot show that visitors can rely on real Cotijuba content or that local editors can keep it current. Legacy anonymous observations do not establish production counts, accuracy or permission to reuse content. The Phase 01 rights matrix records every reviewed asset class as unknown. [Phase 09 playbook](../../../planning/src/phases/phase-09.md#L13) · [Legacy extraction matrix](../../legacy/extraction-matrix.md) · [Legacy rights matrix](../../legacy/rights-matrix.md)

## Outcome

Anonymous visitors can use a staging Cotijuba catalogue with verified, rights-recorded content, including localized static Places pages built from that catalogue rather than fixtures. Visitors see live dataset provenance for Places, boats and Services that advances only when editors publish a complete check of the dataset. Visitors see a public correction contact and report issues outside the app. Local editors can publish, verify, log and resolve corrections, and respond to freshness alerts unaided. A consented island pilot demonstrates the core journeys, including 3G and a ferry offline leg, and leaves a redacted readout, a proven rollback of a published staging batch, including its public catalogue and dataset provenance and an owner-signed go/no-go for Phase 10. If a required gate fails or cannot be performed, record the gap and sign a no-go rather than waiting for a successful pilot. [Roadmap](../../roadmap.md#L22) · [Phase 09 acceptance gate](../../../planning/src/phases/phase-09.md#L197)

## Affected users and systems

Visitors and residents, local editors, businesses and transport providers, the legacy data owner and the product owner. The staging API, editorial surface, localized web and device journeys, and public caches are in scope. Serra remains synthetic and provides the second destination for tenant isolation tests. [SPEC.md](../../../SPEC.md) · [Phase 09 playbook](../../../planning/src/phases/phase-09.md#L17)

## Constraints

- Verification may run alongside upstream implementation. Apply waits for Phase 01 evidence and the actual Phase 07 and 08 capabilities required by the pilot. Use the [Phase 06 packet on main](../phase-06-widgets/plan.md) and consult `origin/p06-8-ci` for its additional CI planning notes, not as evidence of landed capabilities. The Phase 08 packet on main records planned work. [Phase 09 prerequisites](../../../planning/src/phases/phase-09.md#L18) · [Phase 08 packet](../phase-08-verticals/plan.md)
- The owner backs up and exports legacy data, joins real candidates to verification records, and runs the real-input dry-run and approved staging apply. Agents have no access to the legacy database or row-level import artifacts; they develop and test the importer with synthetic inputs. Keep exports, rights and consent records, reverse mappings and identifiable field evidence in restricted storage outside git. Stage only approved batches. Release and production promotion belong to Phase 10. [Legacy migration plan](../../legacy/migration-plan.md) · [Approval list](../../security/APPROVAL-LIST.md)
- Stay on free tiers. Every UI string uses a key in `en`, `pt-BR`, `es`, `fr`, `nl` and `de`. Show content fallback and machine translation per D-14. Follow D-15 and the D-24/D-25 review rules. [Decision register](../../../planning/decisions.md)

## Open questions

| Open question | Recommended answer |
| --- | --- |
| **Human: D-11 rights and D-12 key rotation** | Keep MIT for code, decide content terms separately and require a citable licence and recorded owner keep ruling per source or asset class. Drop or re-collect unresolved items. Ask the owner to rotate legacy keys before export and record the outcome or an explicit deferral. |
| **Human: export volume and quality** | Treat counts as unknown until the owner reconciles same-snapshot admin and visible counts with the candidate manifest using the [Phase 09 export procedure](plan.md#owner-export-reconciliation). For small sets, prefer fresh manual collection through editorial review. Retain the importer, evidence and rollback gate for any legacy batch. |
| **Open: beach records** | Exclude the deprecated `beach_locations` table per Phase 01. Verify beaches through eligible places and cleared static coordinates or fresh field collection. Document this interpretation before accepting the allowlist. |
| **Open: missing editorial capabilities** | Audit merged capabilities first. Reuse Phase 07 routes and authorization. Deliver the smallest missing destination-scoped editorial actions in follow-up units before apply. Escalate any role, scope or auth change to the owner. |
| **Human: editor attribution** | Record the owner’s decision under D-17 and approval-list item 13 before 09-6a and the boat-correction rehearsal, not before the separate publish/verify work in 09-6p. If the owner keeps the fixed audit marker, obtain approval for revised attribution and rehearsal requirements. |
| **Human: usable tide source** | Prefer a current, locally relevant, rights-cleared manual source if it satisfies the Phase 07 series contract. Otherwise use a cleared upstream with a bounded free-tier budget. Keep unavailable honest until cleared and leave the real-tide journey open. Keep weather unavailable pending its own source and contract. [Provider comparison](../../spikes/08-upstream-providers.md) |
| **Human: pilot readiness and consent** | Confirm an editor and backup, recruitment and consent terms, device matrix and pass thresholds before fieldwork. Rehearse reporting through the displayed public `correctionContact` outside the app and logging only a non-personal summary as a signed-in editor. The app stores no visitor personal data. Keep identifiable research evidence outside the application and use anonymous feedback summaries by default and obtain separate permission for attributable quotes or images. |
| **Human: OG artwork, QR and baselines** | Use rights-cleared category art, demonstrate QR codes against canonical staging place URLs and publish the redirect map as a Phase 10 handoff. Ask the owner to accept visual baselines and defer physical QR distribution until canonical production URLs are approved. |
