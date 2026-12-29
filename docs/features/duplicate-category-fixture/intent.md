# Intent: Reject duplicate category ids in destination fixtures

- **Problem:** `parseDestinationDataset` in `packages/core/src/fixture-loader.ts`
  collects category ids into a `Set` without checking for duplicates, unlike
  place ids and slugs. A destination fixture containing two entries with the
  same category `id` (e.g. two `beach` entries with different labels) is
  silently accepted with `{ ok: true }`, leaving ambiguous labels and causing
  key collisions in category lists keyed by `id`.
- **Outcome:** `parseDestinationDataset` returns `{ ok: false }` with an error
  message identifying the duplicate category id and destination id, matching
  the existing duplicate place id and duplicate slug error messages.
- **Affected users and systems:** Fixture authors, destination onboarding, and
  any caller of `parseDestinationDataset` / `createFixtureLoader().loadDestination`
  across `@guia-la/core` and `@guia-la/fixtures`.
- **Constraints:**
  - Keep existing `Result<DestinationData>` return contract (never throw).
  - No new user-facing UI strings; error message is an English developer/fixture
    diagnostic matching sibling errors in `fixture-loader.ts` (all 6 locales
    `en`/`pt-BR`/`es`/`fr`/`nl`/`de` unaffected in app catalogs).
  - No new dependencies or lockfile changes (D-24 stop list).
  - Follow D-15 TDD: commit reproducing test red first, then fix without
    editing that test.
- **Open questions:** GitHub issue #186 carries the `factory:skeleton` label;
  owner should confirm whether it is fine to close via this PR or keep reserved
  for the SK-01 pilot.
