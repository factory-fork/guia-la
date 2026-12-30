# Intent: shared header and responsive navigation

- **Problem:** localized pages today have no shared top header. The destination
  name, offline status, and language control are absent or duplicated inside
  individual screens, switching language sends visitors back to the `/` picker
  instead of keeping them on the same page, and wide screens still show the
  phone bottom bar.
- **Outcome:** every localized page (`/<locale>/...`) renders a single shared
  header showing the destination name (linking to the destination's home page),
  a concise offline indicator when the browser reports offline, and a same-page
  language switcher across all 6 locales. On narrow viewports (`< 768px`), the
  thumb-reachable bottom bar remains at the bottom; on wide viewports
  (`>= 768px`), the exact same widget-filtered links move into the top header.
  The `/` language picker page remains unchanged.
- **Affected users and systems:** visitors on phones and desktop web; root
  layout, shared header, bottom bar, language switcher, offline hook, wide-screen
  hook, locale-path helper, six locale catalogs, and screens that previously
  rendered standalone `<LanguageLink>` elements.
- **Constraints:** no accounts (D-13b); no changes to `apps/app/src/lib/bottom-bar.ts`
  (avoids conflict with concurrent PRs); keep the `/` language picker page; no
  new npm dependencies or lockfile changes (D-24 stop list); do not modify
  `package.json`, `pnpm-lock.yaml`, `.github/workflows/`, `privacy.tsx`, or
  visual baselines; theme tokens only (no raw color literals); all new strings in
  all 6 locales (D-14); SSR-safe hydration (mobile-first, no offline flash).
- **Open questions:** none; destination-specific link sets remain owned by
  `BAR_ITEMS` in `apps/app/src/lib/bottom-bar.ts`.
