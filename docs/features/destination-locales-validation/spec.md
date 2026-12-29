# Spec: destination locales validation (#192)

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. `destinationSchema.safeParse(input)` returns `success: false` with an issue at path `["defaultLocale"]` when `defaultLocale` is not included in `locales`.
  2. `destinationSchema.safeParse(input)` returns `success: false` with an issue at path `["locales"]` when `locales` contains duplicate locale entries.
  3. A valid destination whose `locales` contains only `[defaultLocale]` still returns `success: true`.
  4. Both existing repository fixtures (`packages/fixtures/cotijuba/destination.json` and `packages/fixtures/serra/destination.json`) remain valid.
  5. Error wording matches `destinationRowSchema` in `packages/db/src/validators.ts`.
- **Design:** In `packages/core/src/domain.ts`, update `destinationSchema` to match `destinationRowSchema` (`packages/db/src/validators.ts:67-80`):
  - Add `.refine((l) => new Set(l).size === l.length, "locales must be unique")` to the `locales` field schema.
  - Add `.refine((d) => d.locales.includes(d.defaultLocale), { path: ["defaultLocale"], message: "default locale must be one of locales" })` to `destinationSchema`.
- **i18n:** Schema validation messages are internal developer-facing Zod messages (English), matching all other schemas in `packages/core/src/domain.ts` and `packages/db/src/validators.ts`. No user-facing UI strings or locale catalogs (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`) change (D-14).
- **Flags:** No contradictions with `SPEC.md` or `planning/decisions.md`. Aligns core fixture validation with the existing database contract.
