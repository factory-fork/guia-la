# Spec: phone-parentheses

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. Every `(` in a published phone number must be followed by a matching `)` later in the string.
  2. No `)` may appear without an unmatched `(` preceding it.
  3. Parentheses may not nest: no `(` may appear while another `(` is still open.
  4. Numbers without parentheses and numbers with one or more non-nested matched pairs (e.g. `(91) 90000-0001`, `+55 (91) 90000-0001`, `+55 91 90000-0001`, `(55) (91) 90000-0001`) remain valid.
  5. Invalid examples that must be rejected:
     - `(91 90000-0001` (unclosed opening parenthesis)
     - `91) 90000-0001` (unmatched closing parenthesis)
     - `9(1 90000-0001` (unclosed mid-number opening parenthesis)
     - `((91)) 90000-0001` (nested parentheses at start)
     - `+55 ((91)) 90000-0001` (nested parentheses mid-string)
     - `(91 (9) 0000-0001)` (nested pair inside another pair)
     - `)91( 90000-0001` (reversed parentheses)
     - `(91) 90000-0001(` (trailing unclosed parenthesis)
     - `(91)) 90000-0001` (extra closing parenthesis)
     - `(91) 90000-0001)` (trailing extra closing parenthesis)
     - `(91)( 90000-0001` (unclosed second opening parenthesis)
  6. `publicPhone` in `packages/db/src/service-writes.ts` must enforce the exact same rule as `servicePhoneSchema` in `packages/contracts/src/local-service.ts`, verified by `apps/api/test/service-contact-parity.test.ts`.
  7. Validation must remain linear-time with no backtracking (plain single-pass scan, not a nested regex).
- **Design:**
  - Add a small `hasBalancedParentheses(value: string): boolean` helper using a single `open: boolean` flag and a single `for (const ch of value)` loop:
    - On `"("`: return `false` if `open` is already `true`; otherwise set `open = true`.
    - On `")"`: return `false` if `open` is `false`; otherwise set `open = false`.
    - At end: return `!open`.
  - Call `hasBalancedParentheses(value)` in `servicePhoneSchema`'s existing shape `.refine(...)` check in `packages/contracts/src/local-service.ts` and in `publicPhone` in `packages/db/src/service-writes.ts`.
  - Keep existing character-class, start/end anchor, consecutive-separator, length, and digit-count checks unchanged.
- **i18n:** None. No new user-facing copy; existing schema error message `"phone number"` and DB failure reason `"invalid_contact"` are reused across all 6 locales (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`).
- **Flags:** None.
