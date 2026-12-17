# Plan: suggested edits for published places

Each unit is its own hard PR, with its failing tests committed first (D-15). No
unit merges before the owner approval named in [intent.md](intent.md).

| Unit | Change | Tests that prove it |
| --- | --- | --- |
| SE-1 | PATCH on a published place: owner or admin only, in the `WHERE`; 422 when the result is not publishable. `packages/db/src/place-writes.ts`, `apps/api/src/routes/v1/admin/places.ts` | non-owner 403 with no write and no audit row; owner and admin 200; place without owner, admin only; draft PATCH unchanged; place published between read and write is not changed; clearing `license` on a published place gives 422 |
| SE-2 | Migration and repository for `place_suggestions` | foreign key refuses another destination; status check; accept writes all three rows or none; touched field changed gives a conflict; untouched field changed does not; two accepts at once, one wins; same cases on workerd |
| SE-3 | Contracts, OpenAPI, client and routes | the whole table in the spec, per role; another destination's id gives 404; the A/B route suite covers each new route; limit of 20; no public route exposes a suggestion |
| SE-4 | Job that deletes audit rows and decided suggestions older than 24 months | injected clock; a row one day younger stays; pending suggestions stay; only the named destinations' rows |

**Order:** SE-1 first, because it closes the gap alone. Until SE-3 lands, an
editor who is not the owner asks the owner or an admin to make the change.

**Riskiest step:** accept, in SE-2. It must follow the audited batch in
`place-writes.ts`, with the guard that refuses a write without its audit row.

**Rejected options:**

- PATCH that silently becomes a suggestion. The editor would not know whether the
  change is public.
- Blocking accept on any version change. Two pending suggestions for one place
  would cancel each other.
- A second copy of the whole place for each suggestion. It hides what changed and
  overwrites newer edits.
