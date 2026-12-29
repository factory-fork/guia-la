# Spec: Reject duplicate category ids in destination fixtures

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  - When `dataset.categories` contains two or more entries with the same `id`,
    `parseDestinationDataset` MUST return:
    `{ ok: false, error: { message: 'duplicate category id "<category.id>" in destination <destination.id>' } }`.
  - Check runs after `destinationSchema`, `categorySchema`, and `placeSchema`
    parsing and before iterating `places`.
  - Existing valid fixture sets and all other error cases remain unchanged.
  - Because `createFixtureLoader().loadDestination` delegates to
    `parseDestinationDataset`, bound loaders inherit the check automatically.
- **Design:**
  - Replace `const categoryIds = new Set(categories.map((category) => category.id));`
    in `packages/core/src/fixture-loader.ts` with an explicit loop that checks
    `categoryIds.has(category.id)` before calling `categoryIds.add(category.id)`.
  - Return the exact error format matching duplicate place id and duplicate slug
    checks right below it:
    `` `duplicate category id "${category.id}" in destination ${destination.id}` ``.
- **i18n:** No UI strings added or modified. Error message is a diagnostic
  message in the existing English convention of `fixture-loader.ts`. The test
  fixture entry provides all 6 required locales (`en`, `pt-BR`, `es`, `fr`,
  `nl`, `de`).
- **Flags:** No contradictions with `SPEC.md` or `planning/decisions.md`.
  Issue #186 is labeled `factory:skeleton` (flagged for owner awareness).
