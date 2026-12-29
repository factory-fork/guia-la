# Intent: phone-parentheses

- **Problem:** `servicePhoneSchema` (`packages/contracts/src/local-service.ts`) and its mirror `publicPhone` (`packages/db/src/service-writes.ts`) accept phone numbers with unmatched or nested parentheses such as `(91 90000-0001`, `91) 90000-0001`, and `9(1 90000-0001`. Typing mistakes are stored and published to visitors (issue #189).
- **Outcome:** Both validators reject any phone number whose parentheses are not matched, non-nested `(...)` pairs, while keeping valid formatted numbers accepted and keeping validation strictly linear-time (no regex backtracking).
- **Affected users and systems:** Editors saving visible local service contacts (`packages/db`), public API/admin contracts and OpenAPI validation (`packages/contracts`), and client-side `tel:` / WhatsApp link helpers (`packages/widgets/local-services`).
- **Constraints:**
  - Preserve linear-time validation with zero backtracking (no nested regex patterns; CodeQL `js/redos`).
  - Keep `packages/db`'s `publicPhone` in exact parity with `packages/contracts`'s `servicePhoneSchema` (`packages/db` cannot import `@guia-la/contracts`).
  - No user-facing string or locale catalog changes (D-14 locales `en`, `pt-BR`, `es`, `fr`, `nl`, `de` unchanged; existing `"phone number"` validation issue code/message is reused).
  - No new dependencies or lockfile changes.
- **Open questions:** Empty or digitless parentheses inside the middle of a number (e.g. `91 () 90000-0001`) are out of scope for #189, which asks specifically that every `(` has a matching `)` after it with no nesting.
