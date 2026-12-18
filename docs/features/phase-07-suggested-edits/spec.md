# Spec: suggested edits for published places

- **Intent:** [intent.md](intent.md)
- **Decision:** [D-28](../../../planning/decisions.md), proposed. If approved, it replaces the
  published-place PATCH choice in D-27.

## Who may do what

"Owner" means the editor whose role id is in `places.created_by`. A place with no
`created_by` has no owner, so only an admin decides.

| Action | Owner | Admin | Other editor, same destination | No role for the destination in the URL |
| --- | --- | --- | --- | --- |
| PATCH a draft place | yes | yes | yes (unchanged) | 403 |
| PATCH a published place | yes | yes | 403 | 403 |
| Suggest an edit to a published place | 409 | 409 | yes | 403 |
| List and read suggestions | for own places, and the ones they sent | all | only the ones they sent | 403 |
| Accept or reject | yes | yes | 403 for their own, 404 for others | 403 |
| Withdraw | only the ones they sent | only the ones they sent | only the ones they sent | 403 |

An owner or admin who tries to suggest gets 409: they edit directly. So does anyone
who suggests on a draft, because every editor of the destination can edit it.
The last column is about the destination in the URL. A caller with a role there who
names a suggestion id of another destination gets 404 (requirement 8), as with the
place routes.
Rights are checked when the action runs, not when the suggestion was sent.

## Requirements

1. **PATCH.** On a published place, an editor who is not the owner gets 403
   `forbidden`. Ownership is checked before the version, as publish does. The rule is
   also in the `WHERE` of the `UPDATE`. A place published between the read and the
   write has a new version, so that request gets 409 and changes nothing.
2. **Published rows stay publishable.** This already works for PATCH: a result that
   publish would refuse gives 422 and writes nothing. Accept uses the same check.
3. **Sending a suggestion.** The request has the same shape and validation as PATCH,
   including the place `version` the editor saw; another version gives 409.
   `reviewed` and `reviewed_fields` are refused. The flag check is per field, not
   per request: a field whose text is unchanged must carry its stored
   machine-translated flag, even when another field of the same locale changes.
   Otherwise the answer is 400 and nothing is stored. So a fix to the French name
   cannot mark the unchanged French summary as reviewed: that is for people who edit
   directly. Unknown fields are refused.
4. **What is stored.** The server compares the request with the stored place and
   keeps only the fields that differ, each with its value before and after. Each
   top-level field is one unit, except `content`. There the unit is one field of one
   locale, for example the French name, together with its machine-translated flag.
   A locale that did not exist is recorded as absent. PATCH needs the name and the
   summary of a locale together, so a fix to the French name also carries the French
   summary; the unchanged summary, with its flag as stored, is not stored. If nothing differs, the answer is
   400.
5. **Accept.** The request carries the place `version` the reviewer saw.
   - Another version gives 409.
   - If a stored field no longer has its value from before the suggestion, the
     answer is 409 and the suggestion stays pending.
   - If the place is a draft now, the answer is 409 and the suggestion stays
     pending. It can be accepted after the place is published again.
   - Stored fields are applied one by one to the current place. Accept does not
     reuse PATCH's merge, which replaces a whole locale and would overwrite a newer
     summary. The locale's machine-translated flag is true while either of its
     fields is still marked, as in the Phase 07 spec.
   - Place update, audit row and the suggestion's new status are one `batch`. The
     place `UPDATE` also requires the expected place version, that the place is
     published, that the actor may edit it, and that this suggestion is still
     `pending` for this place and destination.
   - The place `UPDATE` also checks that the result can be published against live
     data, as PATCH does: the destination's default locale can change without a new
     place version, so a check before the batch is not enough.
   - The suggestion `UPDATE` runs only if the place now carries this batch's
     `write_token`. If the place `UPDATE` matched no row, nothing changes: the
     suggestion stays pending and no audit row is written. The server then reads the
     place again. A new version, a draft place or a decided suggestion gives 409. A
     place at the expected version that is still published gives 422: the result
     cannot be published.
   - A last guard, with the same `write_token` condition, makes the batch fail if the
     place changed and the suggestion did not become `accepted`. A status update that
     matches no row is not an SQL error, so the guard must check for it.
   - The suggestion names its author and the person who decided. The audit row
     follows the audit identity rule in force: the role only, or also the role id
     once the owner approves that change.
6. **Reject and withdraw.** They change only the suggestion, and only while it is
   `pending`. A second decision gives 409. A reject may carry a short reason from a
   fixed list, never free text.
7. **Limits.** At most 20 pending suggestions per editor and destination; the next
   one gives 409. The count is part of the `INSERT`, so parallel requests cannot pass
   the limit. The `INSERT` also requires that the place of this destination still
   has the version the editor sent and is still published. A PATCH or an unpublish
   that wins after the version check stores no suggestion; the answer is 409. Lists are paged like the other admin lists.
8. **Isolation.** Every read and write names the destination. A suggestion id from
   another destination is the same 404 as a missing one. So is a suggestion of the
   same destination that the caller may not read.
9. **Never public.** No public route returns a suggestion or its existence.
10. **Personal data.** A suggestion stores role ids, never an email. Every suggestion,
    pending ones included, is deleted 24 months after it was sent. D-17 covers audit
    rows only, so this limit is part of D-28. The job must work before real editors
    use the system.

## Design

Table `place_suggestions`: `id`, `destination_id`, `place_id`, `author_role_id`,
`patch` (JSON, only the fields that differ), `base` (JSON, the same fields before
the change), `status`
(`pending`, `accepted`, `rejected`, `withdrawn`), `reason`, `created_at`,
`decided_by_role_id`, `decided_at`. The foreign key is
`(destination_id, place_id)`, so a suggestion cannot point at another
destination's place. Role ids are not foreign keys, as with `places.created_by`.

Routes under `/v1/admin/destinations/:slug`:

| Route | Answer |
| --- | --- |
| `POST /places/:placeId/suggestions` | 201 |
| `GET /suggestions?status=&cursor=` | 200, filtered by the table above |
| `GET /suggestions/:id` | 200 with the proposed and the current values |
| `POST /suggestions/:id/accept` | 200 with the place |
| `POST /suggestions/:id/reject` | 200 |
| `POST /suggestions/:id/withdraw` | 200 |

- **i18n:** the API returns codes, not text. The admin screen adds strings in all
  six locales (D-14).
- **Flags:** D-27 says published-place PATCH keeps the same-destination scope.
  D-28 changes that if the owner approves it.
