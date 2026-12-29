# Spec: home screen install and update notice

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Per-destination manifest and icons.** Building the web export emits:
   - `manifest.webmanifest` with `name`, `short_name`, `id: "/"`,
     `start_url: "/<defaultLocale>"`, `scope: "/"`, `display: "standalone"`,
     `theme_color` and `background_color` from the destination's light theme
     preset, and `icons` referencing `192x192`, `512x512` (`any` and
     `maskable`).
   - `icons/icon-192.png` (192x192), `icons/icon-512.png` (512x512), and
     `icons/apple-touch-icon.png` (180x180), generated deterministically in pure
     Node (`node:zlib` + CRC32) from the destination's theme tokens.
   - Distinct artwork motifs per destination (`cotijuba` island/wave, `serra`
     mountain peaks, generic horizon fallback for any future destination).
   - HTML shell (`+html.tsx`) links `/manifest.webmanifest` and
     `/icons/apple-touch-icon.png`, declares `apple-mobile-web-app-capable`,
     `mobile-web-app-capable`, `apple-mobile-web-app-title`, and light/dark
     `theme-color` meta tags derived from the destination's theme preset.
2. **Offline caching of manifest and icons.** When `manifest.webmanifest` or
   `icons/*` exist in `dist/`, `build-sw.mjs` includes them in `core` and
   hashes them into the worker `version`, and `sw.js` serves them from the
   current `CORE` cache first.
3. **Install offer.** Web only; returns nothing on native and when already
   running standalone (`display-mode: standalone` or `navigator.standalone`).
   - Tracks distinct localized page paths visited (default threshold: 2),
     resilient to unavailable/throwing browser storage.
   - Permanently records dismissal/refusal per destination
     (`guia-la:install-dismissed:<destinationId>`) so the offer does not return
     after dismissing or refusing the native prompt.
   - Captures `beforeinstallprompt` on Android/Chromium to offer a 1-tap Add
     button; listens for `appinstalled` to clear and silence the offer.
   - On iOS Safari (excluding `CriOS`/`FxiOS`/`EdgiOS`/`OPiOS` and already
     standalone), displays localized step-by-step instructions (Share, then Add
     to Home Screen) with a dismiss button.
   - No push notifications.
4. **Update-ready notice.**
   - Preserves existing first-install behavior: when no prior `guia-core-*`
     cache exists, the worker still takes over immediately (required to clear
     legacy cotiju.app caches).
   - When updating an existing worker, the new worker continues waiting until
     the visitor taps Update, which posts `{ type: "apply-update" }` to the
     waiting worker. The worker calls `self.skipWaiting()`, and the page
     reloads once on `controllerchange`.
   - Dismissing the notice hides it for that waiting update without reloading.
5. **App shell and accessibility.** Both notices mount politely (`role="status"`,
   `accessibilityLiveRegion="polite"`), use `@guia-la/ui` theme tokens and
   `MIN_HIT_TARGET` touch targets, render above `BottomBar` so navigation is
   never covered, and never both stack at once (update notice takes
   precedence).
6. **i18n (D-14).** New `pwa.*` strings live in all six locale catalogs (`en`,
   `pt-BR`, `es`, `fr`, `nl`, `de`).

## Known limits

- The generated PNG icons are clean geometric placeholders derived from each
  destination's theme tokens; final illustrated brand artwork from #216 can
  replace them later without changing the manifest or HTML wiring.
- `apps/app/src/app/[locale]/privacy.tsx` is unchanged because it carries an
  owner-approved promise with a `CHANGED_ON` date.
