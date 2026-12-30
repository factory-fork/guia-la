# Plan — Scope late-evening `noneToday` assertion in transport E2E

## Files that change

- `apps/app/e2e/transport-local-api.spec.ts` — move `const card = page.getByTestId("next-departure");` above the `noneToday` check and scope `page.getByText(text.next.noneToday, { exact: true })` to `card.getByText(text.next.noneToday, { exact: true })`.
- `docs/features/e2e-transport-late-evening/{intent.md,spec.md,plan.md}` — D-15 feature artifacts.
- `docs/evidence/2026-12/e2e-transport-late-evening/runs.txt` — verbatim RED failures observed on CI runs `52646416949`, `52646660967`, `52647159947`, and `52647224832`.

## Order of work

1. Record verbatim RED CI failures (already live on `main@952477f` during `00:33–00:39 UTC` / `21:33–21:39` Belém) in `runs.txt`.
2. Update `apps/app/e2e/transport-local-api.spec.ts`.
3. Run `pnpm typecheck`, `eslint`, `prettier --check`, and `CHECK_DOCS_ONLY=1 ./scripts/check.sh`.
4. Open PR and verify `E2E (Playwright) and test report` + `Fast gate` pass in CI during the same late-evening Belém window.

## Risks

- Low risk: single-locator scoping in one E2E test, matching line 248's existing `card.getByText(day, { exact: true })`.
- Because `next-departure` is strictly narrower than `page`, this change tightens rather than weakens the assertion.
