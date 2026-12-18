# Plan: suggested edits for published places

Each unit is its own hard PR, with its failing tests committed first (D-15). No
unit merges before the owner approval named in [intent.md](intent.md).

| Unit | Change | Tests that prove it |
| --- | --- | --- |
| SE-1 | PATCH on a published place: owner or admin only, checked on read and in the `WHERE`. `packages/db/src/place-writes.ts`, `apps/api/src/routes/v1/admin/places.ts` | red first: non-owner non-admin 403 with no write and no audit row; an admin who is not the owner gets 200; a place without owner, admin only; a place published between read and write is not changed. Must stay green: owner and admin 200; draft PATCH; the existing 422 for a result that cannot be published |
| SE-2 | Migration and repository for `place_suggestions` | foreign key refuses another destination; status check; accept writes the place, the audit row and the status, or nothing; two accepts at once, one wins; accept against reject and accept against withdraw, in both orders, never change the place from a decided suggestion; accept on a place that became a draft changes nothing; a PATCH or unpublish between accept's read and its batch gives 409 and the suggestion is still pending; same field and locale changed gives a conflict, another locale does not; same locale with the other field changed is accepted and keeps the newer text; parallel inserts stop at 20; a PATCH or unpublish between the POST's version check and its insert stores no suggestion and gives 409; accept whose result became unpublishable through a live destination change gives 422, and a stale version gives 409, both with the suggestion pending and no audit row; a successful accept raises the place version by one, and a PATCH with the old version gets 409; accept after the suggestion was deleted gives 404; a review that only cleared the flag of a stored field does not block accept; a reviewer who loses the admin role between the read and the batch gets 403; reject and withdraw by someone who may read but not decide give 403, and a decided suggestion gives 409; same cases on workerd |
| SE-3 | Contracts, OpenAPI, client and routes | the whole table in the spec, per role; a name fix that clears the flag of the unchanged summary gives 400 and stores nothing; another destination's id gives 404; the A/B route suite covers each new route; limit of 20; no public route exposes a suggestion |
| SE-4 | Job that deletes suggestions older than 24 months (D-28). The same job also builds D-17's audit-row pruning, which is not built yet; that part rests on D-17, not on D-28 | injected clock; a row one day younger stays; an old pending suggestion goes too |

**Order:** SE-1 first, because it closes the gap alone. Until SE-3 lands, an
editor who is not the owner asks the owner or an admin to make the change.

**Riskiest step:** accept, in SE-2. It must follow the audited batch in
`place-writes.ts`. The audit insert reads `changes()`, so it stays directly after the
place update. The suggestion update and its guard come after the audit guard.

**Rejected options:**

- PATCH that silently becomes a suggestion. The editor would not know whether the
  change is public.
- Blocking accept on any version change. Two pending suggestions for one place
  would cancel each other.
- A second copy of the whole place for each suggestion. It hides what changed and
  overwrites newer edits.
