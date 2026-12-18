# Intent: suggested edits for published places

- **Problem:** any editor of a destination can change a published place with
  PATCH, and the change is public at once. Publishing the same place is limited
  to its creator or an admin, so the two rules do not match.
- **Outcome:** it works like "Suggest an edit" on Google Maps. The creator of a
  place and the admins of its destination edit it directly. Any other editor of
  the destination sends a suggestion. The public page changes only when the
  creator or an admin accepts it.
- **Affected users and systems:** signed-in editors and admins;
  `packages/db`, `packages/contracts`, `packages/api-client`, `apps/api`. The
  admin screen (07-8) uses it later.
- **Constraints:** every row belongs to one destination; D1 has `batch` only, no
  interactive transaction; audit rows are kept 24 months (D-17); no visitor
  accounts (D-13b); free tiers only (D-08).
- **Out of scope:** suggestions from visitors. They need a separate owner
  decision about spam and personal data.
- **Owner approval needed before merge of any code:** approval-list item 3
  (authorization); item 13 for the role id that `places.created_by` already stores
  on creation (07-6b, `packages/db/src/place-writes.ts`) and for its use by the
  ownership rule; item 13 for the role ids a suggestion stores and their 24-month limit.
- **Open questions:**
  1. Media: any editor of the destination can register media for a published
     place today. Media starts as `draft`. Whoever builds the route that
     publishes media must apply the same rule.
