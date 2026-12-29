# Plan: phone-parentheses

- **Files that change:**
  - `packages/contracts/src/local-service.test.ts` (red tests first)
  - `packages/db/src/service-writes.test.ts` (red tests first)
  - `apps/api/test/service-contact-parity.test.ts` (add parenthesis parity cases)
  - `packages/contracts/src/local-service.ts` (add `hasBalancedParentheses` and invoke it in `servicePhoneSchema`)
  - `packages/db/src/service-writes.ts` (add matching `hasBalancedParentheses` and invoke it in `publicPhone`)
  - `docs/features/phone-parentheses/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/phone-parentheses/runs.txt`
- **Order of work:** (failing tests first — D-15)
  1. Write `intent.md`, `spec.md`, and `plan.md`.
  2. Add reproducing tests in `packages/contracts/src/local-service.test.ts`, `packages/db/src/service-writes.test.ts`, and parity samples in `apps/api/test/service-contact-parity.test.ts`.
  3. Run `vitest` on those three files, capture verbatim RED output, and commit tests + docs first.
  4. Implement `hasBalancedParentheses` in both `packages/contracts/src/local-service.ts` and `packages/db/src/service-writes.ts`.
  5. Re-run `vitest` on those three files (verbatim GREEN output) without editing any committed reproducing test.
  6. Run `VITEST_MAX_WORKERS=2 ./scripts/check.sh` and record verbatim excerpts in `docs/evidence/2026-12/phone-parentheses/runs.txt`.
  7. Commit implementation and evidence, push branch, open PR against `main`, and trigger `/review`.
- **Tests that prove it:**
  - `packages/contracts/src/local-service.test.ts`: asserts unbalanced, reversed, extra, and nested parentheses fail `servicePhoneSchema.safeParse`, and matched non-nested numbers (including `+55 (91) 90000-0001` and `(55) (91) 90000-0001`) still pass.
  - `packages/db/src/service-writes.test.ts`: asserts `repoA.localServices.create` refuses visible contacts with unbalanced, reversed, extra, or nested parentheses as `invalid_contact`, and accepts valid matched non-nested numbers.
  - `apps/api/test/service-contact-parity.test.ts`: asserts `serviceContactSchema` and `visibleContactValid` agree on all new parenthesis cases.
- **Risks and the riskiest step:**
  - Divergence between `servicePhoneSchema` and `publicPhone`, because `packages/db` cannot import `@guia-la/contracts`. Mitigated by keeping the helper identical in both files and expanding `apps/api/test/service-contact-parity.test.ts`.
  - Empty/digitless parentheses inside a number (e.g. `91 () 90000-0001`) remain accepted because they are balanced and non-nested; explicitly out of scope for #189.
  - Existing stored rows with unbalanced parentheses are not mutated; taking down or withdrawing consent on such rows remains unblocked via `suppressesOnly`.
- **Rejected options:**
  - Nested regex pattern: rejected because the validator must remain non-backtracking (`js/redos` comment in `local-service.ts`).
  - Depth counter allowing nested pairs (`((91))`): rejected because #189 explicitly forbids a pair inside another pair.
  - Importing `@guia-la/contracts` from `packages/db`: rejected by existing package boundary.
