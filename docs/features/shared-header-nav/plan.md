# Plan: shared header and responsive navigation

## Files that change

New files:
- `apps/app/src/lib/locale-path.ts` — pure `switchLocalePath(pathname, search, nextLocale)`.
- `apps/app/src/lib/locale-path.test.ts` — unit tests for `switchLocalePath`.
- `apps/app/src/hooks/use-online.ts` — SSR-safe connectivity hook reusing `@/lib/net`.
- `apps/app/src/hooks/use-wide-screen.ts` — SSR-safe breakpoint hook (`WIDE_BREAKPOINT = 768`).
- `apps/app/src/components/site-header.tsx` — shared top header with destination name, offline badge, wide-screen nav, language switcher, side padding that follows the left/right safe-area insets, and its own height kept from `onLayout` for the language menu.
- `apps/app/src/components/site-header.dom.test.tsx` — DOM + SSR tests for `SiteHeader`, `BottomBar` responsiveness, `LanguageLink` menu, and `SharedHeaderContext` deduplication.
- `apps/app/src/lib/locale-path-query.test.ts` — unit tests for `serializeQueryParams`.
- `apps/app/src/components/site-header-review-fixes.dom.test.tsx` — regression tests for PR #262 review findings (no-JS anchor, native `Modal`, native query params, and `PageArea` safe-area insets).
- `apps/app/src/components/site-header-access.dom.test.tsx` — focus returns to the trigger after a choice, VoiceOver's escape closes the native menu, wide navigation wraps for large text, the menu follows a wrapped header's button on web and native, the native Modal gets the edge-to-edge window props and follows a later `onLayout`, the web menu follows the clamp, is measured again after a window size change and after the header lays out again at the same window size, keeps one option plus the menu's borders and top padding on a short window, and the header keeps its side safe areas.
- `apps/app/e2e/language-menu.spec.ts` — every language can be reached by scrolling the menu at 640x280 and 320x256, and the menu stays in the window under a wrapped header (proven wrapped, at a height where the one-row estimate would overflow).
- `docs/features/shared-header-nav/{intent.md,spec.md,plan.md}`.
- `docs/evidence/2026-12/shared-header-nav/runs.txt`.

Modified files:
- `apps/app/src/components/language-link.tsx` — add `SharedHeaderContext`, no-JS `<Link href="/">` fallback before hydration, web disclosure popover with `Escape`/outside dismiss, native `Modal` overlay with backdrop/back-button dismiss and `useGlobalSearchParams()` filter preservation, `variant="link"` fallback for standalone renders outside `_layout.tsx`, and a menu frame that measures the trigger's bottom edge on open, again on a window size change and again when the header's height changes at the same window size, follows the native Modal's `onLayout` height in the shared edge-to-edge window, follows the clamp on web through the menu's margin, and keeps one option plus the menu's two borders and top padding on screen (falling back to the one-row estimate before it is measured).
- `apps/app/src/components/bottom-bar.tsx` — hide on wide screens (`>= 768px`) using `useIsWideScreen()`.
- `apps/app/src/components/page-area.tsx` — zero top inset only when `SharedHeaderContext` is active on localized routes; preserve bottom inset on wide viewports (`>= 768px`) where `BottomBar` is hidden.
- `apps/app/src/app/_layout.tsx` — render `<SiteHeader />` and wrap the `<Stack>` in `<SharedHeaderContext.Provider value={true}>`.
- `apps/app/src/app/[locale]/index.tsx` — pass `variant="link"` on inner `<LanguageLink />` (hidden inside `_layout.tsx`).
- `apps/app/src/app/[locale]/places/[slug].tsx` — pass `variant="link"` on inner `<LanguageLink />` (hidden inside `_layout.tsx`).
- `apps/app/src/components/page-hero.tsx` — pass `variant="link"` on inner `<LanguageLink />` (hidden inside `_layout.tsx`).
- `apps/app/src/components/places-top.tsx` — pass `variant="link"` on inner `<LanguageLink />` (hidden inside `_layout.tsx`).
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json` — add `nav.offline` and `nav.chooseLanguage`.

Unchanged on purpose:
- `apps/app/src/lib/bottom-bar.ts` (avoids conflict with open PR #256).
- `apps/app/src/app/index.tsx` (`/` language picker page required by S1).
- `apps/app/src/app/[locale]/privacy.tsx`, `package.json`, `pnpm-lock.yaml`, `.github/workflows/`, visual baselines.

## Order of work (TDD)

1. Write D-15 docs and failing tests (`locale-path.test.ts`, `site-header.dom.test.tsx`).
2. Run targeted vitest (red), record verbatim output, commit red.
3. Implement `locale-path.ts`, `use-online.ts`, `use-wide-screen.ts`, `language-link.tsx`, `site-header.tsx`, `bottom-bar.tsx`, `_layout.tsx`, screen `variant="link"` props, and all 6 locale catalogs.
4. Run targeted vitest suite (green), `pnpm i18n:check`, `pnpm typecheck`, `eslint`, `prettier --check`, and `CHECK_DOCS_ONLY=1 ./scripts/check.sh`.
5. Record verbatim RED/GREEN and check outputs in `docs/evidence/2026-12/shared-header-nav/runs.txt` and commit.
6. Push branch and open PR (`Closes #218`).

## Risks

- **Duplicate landmarks / testIDs**: mitigated by `SharedHeaderContext` suppressing inner `<LanguageLink />` inside `_layout.tsx`, and `useIsWideScreen()` mutually excluding `top-nav` and `bottom-bar`.
- **Hydration mismatch on desktop**: mitigated by `useSyncExternalStore` hydration guard in both `useOnline` (`true` on SSR) and `useIsWideScreen` (`false` on SSR), matching `install-banner.tsx`.
- **Small phone overflow (`320px`)**: single compact row on narrow screens with `flex: 1` truncated destination name and `MIN_HIT_TARGET` controls.
- **Standalone unit test compatibility**: `variant="link"` keeps existing `home.dom.test.tsx`, `places-journey.dom.test.tsx`, and `place-page.dom.test.tsx` unmodified and green without weakening assertions.
- **Popover z-index / stacking**: `SiteHeader` sets `position: "relative", zIndex: 20` and the menu popover uses `zIndex: 30` so it opens cleanly above the screen content.

## Tests that prove it

- `apps/app/src/lib/locale-path.test.ts`
- `apps/app/src/components/site-header.dom.test.tsx`
- Existing suites: `home.dom.test.tsx`, `places-journey.dom.test.tsx`, `place-page.dom.test.tsx`, `bottom-bar.test.ts`
- Gates: `pnpm i18n:check`, `pnpm typecheck`, `eslint`, `prettier --check`, `CHECK_DOCS_ONLY=1 ./scripts/check.sh`
