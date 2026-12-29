# Plan: driver-contact

- **Files that change:**
  - `packages/widgets/local-services/src/screen.test.tsx` (failing tests first)
  - `packages/widgets/local-services/src/screen.tsx` (email fallback, `onCall` return type, per-card attempt counter, failure alert, and `ServiceCard` key)
  - `packages/widgets/local-services/src/manifest.ts` (register `email`, `callFailed`, and `whatsappFailed` keys)
  - `packages/widgets/local-services/locales/{de,en,es,fr,nl,pt-BR}.json` (add `email`, `callFailed`, and `whatsappFailed` strings in all six catalogs)
  - `docs/features/driver-contact/{intent.md,spec.md,plan.md}`
  - `docs/evidence/2026-12/driver-contact/phone.png`
- **Order of work:** (failing tests first — D-15)
  1. Write `intent.md`, `spec.md`, and `plan.md`.
  2. Reproduce both gaps in `screen.test.tsx` with synthetic rows and controlled promises, and commit the failing tests first.
  3. Update `screen.tsx`:
     - Widen `onCall` on `LocalServicesScreenProps` and `ServiceCard` from `(href: string) => void` to `(href: string) => unknown`, and return `Linking.openURL(href)` directly from the default `openLink` helper so rejected link opens propagate to the caller.
     - Keep the `joinHref` link handler wrapped in `void Promise.resolve(onCall(joinHref)).catch(() => undefined)` so a rejected join link does not trigger an unhandled rejection or a driver-contact alert.
     - When `tel` is absent and `service.contact?.email` is present, render a selectable `email` line instead of `noContact`.
     - Add a per-card `attempt` ref counter (`useRef(0)`) and `failure` state (`"callFailed" | "whatsappFailed" | null`) inside `ServiceCard`. On press, `contact(href)` increments `attempt.current`, captures `current`, clears `failure` to `null` (so retrying clears any prior alert immediately), and awaits `onCall(href)`. In `catch`, it sets `failure` to `"callFailed"` or `"whatsappFailed"` only when `current === attempt.current`, dropping stale failures from superseded presses on the same card.
     - Render the failure message as selectable text with `role="alert"` followed by `phone`.
     - Re-key `ServiceCard` with `key={JSON.stringify([service.id, service.contact?.phone, service.driver?.whatsapp])}` instead of `service.id`. Changing the service id, phone, or WhatsApp flag remounts the card with fresh `failure` (`null`) and `attempt` (`0`) state, clearing any visible failure and isolating late rejections to the unmounted card instance.
  4. Register and translate `email`, `callFailed`, and `whatsappFailed` in `manifest.ts` and all six locale catalogs.
  5. Run widget and workspace checks and capture a phone viewport screenshot.
- **Tests that prove it:** (`describe("driver contact")` in `packages/widgets/local-services/src/screen.test.tsx`)
  - `"shows the published email alone when there is no phone"` — renders selectable published email when `phone` is `null`, omits `noContact`, and renders no action button.
  - `"reports a rejected call through Linking and clears on success"` / `"reports a rejected whatsapp through Linking and clears on success"` — proves the widened `onCall` / returned `Linking.openURL` promise surfaces `callFailed` or `whatsappFailed` with the phone number in `role="alert"`, and clears the alert when retried successfully.
  - `"drops a synchronous failure when the phone changes"` — proves synchronous throws are caught and that re-keying `ServiceCard` on `phone` clears the failure alert immediately.
  - `"ignores a late call rejection after a successful WhatsApp press"` — proves the per-card `attempt` ref counter drops a stale rejection after a newer press on the same card.
  - `"ignores a late call rejection after a phone change"` — proves re-keying `ServiceCard` remounts the card so a late rejection from the previous phone never appears on the new card.
- **Risks and the riskiest step:**
  - **Silent browser handoffs:** Browsers can silently ignore `tel:` or WhatsApp links without throwing or rejecting. Because the widget only reports observable throws and rejections, silent blocks remain undetected; the fallback alert intentionally covers only observable failures (per `intent.md`).
  - **Dependence on the `ServiceCard` key:** Clearing `failure` and resetting `attempt.current` on contact changes depends on `key={JSON.stringify([service.id, service.contact?.phone, service.driver?.whatsapp])}`. Reverting to `key={service.id}` or dropping `phone` / `whatsapp` from the key would silently leave stale alerts visible or let a late rejection attach to a replaced number.
  - **Shared `onCall` handler for `joinHref`:** Because `openLink` now returns the `Linking.openURL` promise instead of swallowing rejections, the `join` link must keep its own `.catch(() => undefined)` guard (and `screen.tsx` wraps it in `Promise.resolve(...)` to handle synchronous non-promise returns).
  - **No `key` change test for `whatsapp` flag alone:** Re-keying includes `service.driver?.whatsapp`, while the current phone-change tests cover changing `phone`; if `whatsapp` changes without changing `phone`, remounting clears any prior alert from the old action set.
- **Rejected options:**
  - Syncing resets via `useEffect` on `service.id`/`phone`/`whatsapp`: rejected in favor of React key-based remounting, which resets `failure` and `attempt` in a single render with no stale-frame flicker.
  - Tracking failed state in `LocalServicesScreen` by card id: rejected because per-card state with key remounting keeps failure recovery local to `ServiceCard`.
