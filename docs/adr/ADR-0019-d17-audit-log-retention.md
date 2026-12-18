# 19. Audit log identity and retention

- **Decision register:** D-17
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** medium once production audit rows exist; deleted rows cannot be restored
- **Related:** [decision register](../../planning/decisions.md); D-09 (editor authentication); D-15 (guardrails); [APPROVAL-LIST](../security/APPROVAL-LIST.md) item 13

## Context

Every editor write produces a `content_audit` row in the same batch. The row must be useful for investigating a change without becoming a store of personal data. 07-6a wrote a fixed `redacted` marker in `editor` ([place-audit.ts:17](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/place-audit.ts#L17)).

## Options considered

The register records no alternatives. The open choice was whether audit rows keep the editor identity; the retention period is 24 months.

## Decision

The retention policy for audit rows is 24 months (enforcement pending). No visitor personal data is stored.

Amendment (2026-12-17, PR #75): each place and media audit row stores the pseudonymous `editor_roles.id` of the editor who made the change, never the email or a hash of it. The `source` and `source_url` columns still hold the `redacted` markers. The job that deletes rows older than 24 months must work before real editors use the system. Owner approval: https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475. 07-6a wrote the fixed marker `redacted`; PR #120 stores the role id, and rows written before it keep `redacted`.

What an audit row holds (`content_audit` in [packages/db/src/schema/admin.ts](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/schema/admin.ts#L36)): destination id; source and source URL; `checked_at` and `occurred_at` instants; `editor` and `actor_role`; entity type and id; action (`create`, `update`, `publish`, `unpublish`, `delete`); route; short before/after summaries; write token. The summaries hold versions and changed column names, never content text or an address (07-6a).

## Evidence

Owner decision, 2026-12-08, recorded by this governance PR. Owner decision on the identity form, 2026-12-17: https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475. The schema and the 07-6a write path are the evidence for what a row holds.

## Consequences

The retention policy is 24 months; until the pruning job exists, rows are kept indefinitely. `content_audit.editor` holds the pseudonymous `editor_roles.id` of the editor, which `editor_roles` links to an email while the grant exists. `places.created_by` holds the creator's id in the same form. The 24-month policy applies to `content_audit` rows. The pruning or archival job is not built; that is an open item. Approval-list item 13 still governs the telemetry side.
