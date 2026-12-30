# Intent — Scope late-evening `noneToday` assertion in transport E2E

## Problem

Every evening in Belém (`America/Belem`, UTC-3) after the last boat of the day departs, both the `next-departure` card and the `today` section legitimately render `"No more boats today"` (`"Não há mais barcos hoje"`). Because `apps/app/e2e/transport-local-api.spec.ts:233` queries `page.getByText(text.next.noneToday, { exact: true })` across the whole page, Playwright strict mode fails with 2 matching elements — breaking `E2E (Playwright) and test report` and `Fast gate` on every PR running CI during the late-evening Belém window (`~23:00–02:59 UTC`).

## Outcome

Scope the `noneToday` assertion to `const card = page.getByTestId("next-departure")` (matching line 248's existing `card.getByText(day, { exact: true })`), keeping the assertion equally strict while distinguishing the `next-departure` card from the `today` section.

## Users

Every contributor and agent running CI in the evening Belém timezone window.

## Constraints

- Never weaken or skip the assertion (`APPROVAL-LIST.md` item 12).
- Change only `apps/app/e2e/transport-local-api.spec.ts` and D-15 docs/evidence.
- No production code, dependency, lockfile, or workflow changes.

## Open questions

None.
