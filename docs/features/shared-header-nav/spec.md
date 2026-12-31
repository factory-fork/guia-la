# Spec: shared header and responsive navigation

Related: issue #218, #217, #216, decisions D-13b, D-14, D-15, D-24.

## Locale Path Rewriting (`apps/app/src/lib/locale-path.ts`)

1. `switchLocalePath(pathname, search, nextLocale)` rewrites `/<oldLocale>/...`
   plus optional query string to `/<nextLocale>/...` with the same query string.
2. Normalizes leading `?` on `search`, drops empty `"?"`, removes trailing
   slashes and collapses duplicate slashes in the path suffix so no
   protocol-relative path (`//...`) can be emitted.
3. Also handles query strings embedded in `pathname` when `search` is empty.
4. Validates both the existing leading segment and `nextLocale` against
   `isLocale`:
   - If `nextLocale` is invalid, returns `"/"`.
   - If `pathname` has no valid leading locale segment, returns `/<nextLocale>`
     without carrying over an unrelated route's query string.

## Connectivity & Viewport Hooks

1. `useOnline()` (`apps/app/src/hooks/use-online.ts`) reuses `isOnline` and
   `subscribeOnline` from `@/lib/net` via `useSyncExternalStore`. The server
   snapshot is always `true` so static HTML and initial hydration never flash
   the offline indicator.
2. `useIsWideScreen()` (`apps/app/src/hooks/use-wide-screen.ts`) exports
   `WIDE_BREAKPOINT = 768` and uses `useWindowDimensions()` gated by a
   `useSyncExternalStore` hydration flag (server snapshot `false`). Static HTML
   and initial client hydration stay mobile-first so `e2e/no-js.spec.ts` keeps
   one navigation bar in raw HTML and desktop hydration never mismatches.

## Shared Header (`apps/app/src/components/site-header.tsx`)

1. Rendered in `apps/app/src/app/_layout.tsx` above `<Stack>` only when
   `barLocale(pathname) !== null` (hidden on `/`, `/storybook`, `/+not-found`).
2. Uses `role="banner"`, theme tokens (`colors.bar`, `colors.onBar`,
   `colors.highlight`, `colors.onHighlight`, `colors.surface`, `colors.warning`,
   `colors.text`), `paddingTop: Math.max(insets.top, spacing.xs)` and
   `paddingBottom: spacing.xs`. Side padding is
   `Math.max(insets.left, spacing.lg)` on the left and the same with
   `insets.right` on the right, so a notch on one side of a phone on its side
   never covers the header's content.
3. Shows:
   - Destination name resolved from `destinationDefinitions` (fallback to
     `t("common.appName")`), linked to `/${locale}` (not an `<h1>` so each page
     keeps exactly one `<h1>`).
   - Not the page title, which issue #218 also listed: it stays in each page's
     `<h1>`, so it isn't shown twice.
   - Concise offline badge (`testID="offline-badge"`) only when `!online`,
     styled like `OfflineBanner` (surface background, warning border and
     decorative dot, text token) with `t("nav.offline")` and polite live region.
   - On wide screens (`>= 768px`): the exact same widget-filtered `BAR_ITEMS`
     from `@/lib/bottom-bar`, with `role="navigation"`,
     `aria-label={t("nav.label")}`, `testID="top-nav"`, `testID="bar-${id}"`,
     `aria-current="page"` and `accessibilityState={{ selected: on }}`. The
     links wrap onto another row when large text needs it, and one link longer
     than the row has its label cut short.
   - The same-page `LanguageLink` switcher (`variant="menu"`).
4. Wraps the page `<Stack>` in `<SharedHeaderContext.Provider value={true}>` so
   inner `<LanguageLink />` instances inside `Home`, `PlaceDetail`, `PlacesTop`,
   and `PageHero` return `null` inside `_layout.tsx` (zero duplicate
   `testID="language-link"`).

## Same-Page Language Switcher (`apps/app/src/components/language-link.tsx`)

1. Exports `SharedHeaderContext = createContext(false)` and `LanguageLink`.
2. When rendered inside `SharedHeaderContext` (`true`), returns `null`.
3. `variant="menu"` (default, used by `SiteHeader`):
   - Before hydration / without JS (`useSyncExternalStore` server snapshot
     `false`), renders the real `<Link href="/">` anchor (`testID="language-link"`)
     as progressive enhancement so no-JS and pre-hydration visitors can always
     reach the language picker.
   - Once hydrated, renders trigger `<Pressable testID="language-link" role="button" accessibilityRole="button">`
     showing the 2-letter uppercase code, `aria-expanded={open}`,
     `aria-controls={menuId}`, `minHeight: MIN_HIT_TARGET`, and accessible label
     `"${code}, ${t("home.language", { language: t(\`locales.${locale}\`) })}"`.
   - On web, opening renders an accessible disclosure group (`testID="language-menu"`,
     `role="group"`, `aria-label={t("nav.chooseLanguage")}`) positioned below
     the trigger, reading `window.location.search` only on the client when open,
     and closing on `Escape` or a link press (both return focus to the
     trigger), or outside `mousedown`.
   - On native (`Platform.OS !== "web"`), opening renders the same 6-locale
     option list inside a transparent `<Modal>` with a full-screen dismiss
     backdrop (`testID="language-menu-backdrop"`), so taps outside the header
     bounds reach every option. `onRequestClose` (Android back button) and
     `onAccessibilityEscape` (VoiceOver) also close it. Query
     parameters are read via `useGlobalSearchParams()` and serialized with
     `serializeQueryParams(pathname, params)` (omitting `locale`, matching
     `slug`, internal `__*` keys, and empty values).
   - On both, the open menu never reaches past the window (browser zoom
     shrinks it and the menu follows; pinch zoom pans over it instead). When it
     opens, the trigger's bottom edge is measured (`measureInWindow`) and the
     menu starts there on native (web anchors it to the trigger) with its
     height capped at the room below it, minus the bottom inset. The options
     scroll inside it. Before the measurement (and in the static export) the
     one-row header estimate is used, so the first render never changes
     (React hydration). The exported page hides the body's overflow, so on a
     phone on its side or at 400% zoom nothing else could reach the last
     languages. With large text the navigation wraps and the button sits
     lower; the measured edge keeps the menu in the window then too.
   - On native, the transparent `Modal` shares the app window's origin, so
     the button's measured edge needs no mapping. Expo SDK 58 makes Android
     edge-to-edge mandatory (`@expo/prebuild-config` `withEdgeToEdge.js:40-44`
     says `edgeToEdgeEnabled` is no longer available), and React Native 0.88.2
     treats `statusBarTranslucent`/`navigationBarTranslucent` as on when it is
     (`ReactModalHostView.kt:83-94`; the Dialog window then gets
     `enableEdgeToEdge()` at `:396-400`, and `WindowUtil.kt:38-66` tracks the
     flag). The `Modal` sets both props explicitly. Fabric's `measureInWindow`
     is shadow-tree geometry, not screen geometry
     (`ReactCommon/react/renderer/dom/DOM.cpp:527-539`), so it is never asked
     to report the Dialog's offset.
   - The native menu's cap follows the Modal content view's `onLayout`
     (`nativeEvent.layout.height`), not a one-time measurement: Android can
     lay the Dialog out after the app window changes, and `onLayout` reports
     every change. The button stays in the app window, so it is not measured
     again for that.
   - A window size change while the menu is open (resize, rotation) measures
     the button again, so a re-wrapped header never leaves a stale limit. The
     header can also lay out again while the window keeps its size (the
     offline badge appears, the navigation wraps): `SiteHeader` keeps its own
     height from `onLayout` and passes it to the menu, whose effect measures
     the button again when it changes. The menu stays open and the keyboard
     keeps its place.
   - The menu keeps at least one option on screen: `MIN_HIT_TARGET` plus the
     menu's two 1 px borders and the list's top padding, because these leave
     less than a hit target inside the outer menu. A real window can be short enough that the
     4 px gap plus one option does not fit below the button: the menu then
     starts higher, giving up the gap rather than the option. When even one
     option does not fit in the window, the excess is clipped; nothing
     smaller would be usable. Web places the menu with CSS below the trigger,
     so it follows the clamp by the same amount as a margin: the margin is
     the 4 px gap off the clamp and shrinks (even below zero) when the clamp
     moves the start up.
   - Not checked on a device (only reasoned from source and the DOM tests):
     on iOS and Android (also before Android 15), check the 4 dp gap with the
     status bar visible, then resize in split screen with the menu open and
     scroll to the last language.
4. `variant="link"` (used inside screens for standalone DOM tests rendered
   outside `_layout.tsx`): keeps the original `<Link href="/">` fallback without
   calling `usePathname()`, so existing standalone tests remain unchanged.

## Bottom Bar & Safe Areas (`apps/app/src/components/bottom-bar.tsx`, `apps/app/src/components/page-area.tsx`)

1. `BottomBar` consumes `useIsWideScreen()`. Returns `null` when `locale === null`
   or `isWide` is `true`, so only one main navigation landmark exists at any
   viewport size after hydration.
2. Keeps `testID="bottom-bar"`, `role="navigation"`,
   `aria-label={t("nav.label")}`, and `testID="bar-${id}"` unchanged on phones.
3. `PageArea` zeroes `top` only when `SharedHeaderContext` is `true` on a
   localized route (`SiteHeader` owns `insets.top`, avoiding a double status-bar
   gap on notched phones), and zeroes `bottom` only when `BottomBar` is shown
   (localized and `!isWide`), preserving `insets.bottom` on wide tablets
   (`>= 768px`) and both insets on non-localized routes.

## i18n Keys (all 6 locales: `en`, `pt-BR`, `es`, `fr`, `nl`, `de`)

Added under `nav`:
- `offline`
- `chooseLanguage`
