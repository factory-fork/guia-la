# Spec: suggested edits for published places

- **Intent:** [intent.md](intent.md)
- **Decision:** [D-28](../../../planning/decisions.md), proposed. It replaces the
  published-place PATCH choice in D-27.

## Who may do what

"Owner" means the editor whose role id is in `places.created_by`. A place with no
`created_by` has no owner, so only an admin decides.

| Action | Owner | Admin | Other editor, same destination | Other destination |
| --- | --- | --- | --- | --- |
| PATCH a draft place | yes | yes | yes (unchanged) | 403 |
| PATCH a published place | yes | yes | 403 | 403 |
| Suggest an edit to a published place | 409 | 409 | yes | 403 |
| List and read suggestions | for own places | all | only the ones they sent | 403 |
| Accept or reject | yes | yes | 403 | 403 |
| Withdraw | no | no | only the ones they sent | 403 |

An owner or admin who tries to suggest gets 409: they edit directly. Rights are
checked when the action runs, not when the suggestion was sent.

## Requirements

1. **PATCH.** For an editor who is not the owner, the `UPDATE` matches a draft
   only. The rule is in the `WHERE`, so a place published between the read and
   the write is not changed. The answer is 403 `forbidden`.
2. **Published rows stay publishable.** A direct edit or an accepted suggestion
   that would leave a published place without what publish requires gives 422 and
   writes nothing. This is the check D-27 asks for.
3. **Suggestion.** It holds the fields to change, in the same shape and with the
   same validation as PATCH, plus the values those fields had when it was sent.
   Unknown fields are rejected. A suggestion that changes nothing gives 400.
4. **Accept.** The request carries the place `version` the reviewer saw.
   - Another version gives 409.
   - If a touched field no longer has the value it had when the suggestion was
     sent, the answer is 409 and the suggestion stays pending. Changes to other
     fields do not block it, so one accepted suggestion does not cancel the rest.
   - Place update, audit row and the suggestion's new status are one `batch`. All
     are written or none.
   - The audit row names the person who accepted. The suggestion row names the
     author.
5. **Reject and withdraw.** They change only the suggestion. A decided suggestion
   never changes again; a second decision gives 409. A reject may carry a short
   reason from a fixed list, never free text.
6. **Limits.** At most 20 pending suggestions per editor and destination; the next
   one gives 409. Lists are paged like the other admin lists.
7. **Isolation.** Every read and write names the destination. A suggestion id from
   another destination is the same 404 as a missing one.
8. **Never public.** No public route returns a suggestion or its existence.
9. **Personal data.** A suggestion stores role ids, never an email. Decided
   suggestions follow the 24-month limit of D-17. The job that deletes old audit
   rows also deletes decided suggestions, and must work before real editors use
   the system.

## Design

Table `place_suggestions`: `id`, `destination_id`, `place_id`, `author_role_id`,
`patch` (JSON), `base` (JSON, the touched fields before the change), `status`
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
  D-28 changes that.
