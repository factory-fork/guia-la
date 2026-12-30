# Spec — Scope late-evening `noneToday` assertion in transport E2E

## Behavior

In `expectBoats` (`apps/app/e2e/transport-local-api.spec.ts`):

1. When `first !== undefined` and `boats.data.departures.every((d) => d.day !== "today")`, assert that `card.getByText(text.next.noneToday, { exact: true })` is visible, where `card = page.getByTestId("next-departure")`.
2. Reuse the same `card` locator for lines 244–249 (no duplicate locator definition).
3. All other assertions (`heading`, `next-departure-time`, `day`, `routeName`, `operator`, `provenance`) remain unchanged.

## Acceptance criteria

- Zero changes to production code.
- Assertion checks the exact `next-departure` card instead of matching any text node on the page.
- `E2E (Playwright) and test report` and `Fast gate` pass in CI during the late-evening Belém window (`00:00–02:59 UTC`).
