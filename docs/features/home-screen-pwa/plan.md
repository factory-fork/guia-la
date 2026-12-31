# Plan: home screen install and update notice

## Order of work

1. **Red (failing tests committed first):**
   - `tools/offline/build-manifest.test.ts` — manifest contents per destination,
     PNG signatures/dimensions/determinism, distinct destination icons, invalid
     variant rejection, `build-sw` inclusion of manifest/icons when present,
     and `sw.js` `apply-update` message handler + offline serving of
     `/manifest.webmanifest` and `/icons/icon-192.png`.
   - `apps/app/src/lib/install-prompt.test.ts` — standalone detection, iOS
     Safari detection (positive + CriOS/FxiOS/desktop/iPadOS cases), engagement
     threshold, permanent per-destination dismissal, storage failure
     resilience, and mode resolution.
   - `apps/app/src/lib/offline-worker.dom.test.ts` — add tests for waiting
     worker detection (`registration.waiting` and `updatefound`/`statechange`),
     no notice on first install, `applyOfflineUpdate()` posting `apply-update`
     and reloading once on `controllerchange`, and dismissing the notice.
   - `apps/app/src/components/pwa-banners.dom.test.tsx` — `InstallBanner`
     (hidden on native/standalone/dismissed/under-threshold, native prompt flow
     + permanent dismissal, iOS Safari steps + dismiss), `UpdateBanner` (hidden
     when no update, polite live region, apply and dismiss actions).
2. **Green (implementation):**
   - `tools/offline/build-manifest.mjs` + `tools/offline/build-manifest.d.mts`
   - Update `tools/offline/build-sw.mjs` (include `manifest.webmanifest` and
     `icons/` in `core` when present) and `tools/offline/sw.js` (`apply-update`
     message handler + serve `/manifest.webmanifest` and `/icons/` from `CORE`)
   - Update `package.json` (`offline:build`, `export:web`, `export:web:serra`)
   - Update `apps/app/src/app/+html.tsx` (manifest, apple-touch-icon,
     mobile-web-app-capable, theme-color meta tags from tokens)
   - Add `apps/app/src/lib/install-prompt.ts`
   - Extend `apps/app/src/lib/offline-worker.ts` (update listeners,
     `subscribeOfflineUpdate`, `applyOfflineUpdate`, `dismissOfflineUpdate`)
   - Add `apps/app/src/components/install-banner.tsx` and
     `apps/app/src/components/update-banner.tsx`
   - Wire both into `apps/app/src/app/_layout.tsx` (via a small `PwaNotices`
     component right above `BottomBar`)
   - Add `pwa.*` keys to all 6 locale catalogs in
     `apps/app/src/i18n/locales/*.json`
3. **Verify:** targeted vitest green run, `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh`,
   and `NO_COLOR=1 pnpm check:ci --only s1,credentials,widgets-cotijuba-web,widgets-serra-web,a11y-app`.
   Save verbatim excerpts to `docs/evidence/2026-12/home-screen-pwa/runs.txt`.

## Files that change

- `docs/features/home-screen-pwa/{intent.md,spec.md,plan.md}`
- `docs/evidence/2026-12/home-screen-pwa/runs.txt`
- `tools/offline/{build-manifest.mjs,build-manifest.d.mts,build-manifest.test.ts,build-sw.mjs,sw.js}`
- `package.json`
- `apps/app/src/app/{+html.tsx,_layout.tsx}`
- `apps/app/src/lib/{install-prompt.ts,install-prompt.test.ts,offline-worker.ts,offline-worker.dom.test.ts}`
- `apps/app/src/components/{install-banner.tsx,update-banner.tsx,pwa-banners.dom.test.tsx}`
- `apps/app/e2e/install-banner.spec.ts` (added for issue #285)
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`

## Fix for issue #285

The built app runs React Compiler, which the unit tests do not.

- The install mode is the `useSyncExternalStore` snapshot itself, so React
  reads it again after each notification. `getInstallPromptVersion` and its
  counter are gone.
- "Add" and "Not now" remove the popup. If the focus was inside it, it moves to
  the current page's link in the bottom bar, or in the header on a wide screen
  (the first link there on a page without one, such as the privacy page),
  before the popup goes and without delaying `prompt()`. A popup that closes by
  itself does not move the focus.
- `apps/app/e2e/install-banner.spec.ts` covers both against the built site.

## Risks

- Changing `sw.js` must not break first-install immediate takeover (legacy
  cotiju.app cache cleanup in `offline.test.ts` and `old-app-copy.spec.ts`).
- `build-sw.mjs` tests expect `plan.core` without manifest/icons when those
  files are absent from a synthetic export directory.
- `+html.tsx` runs during static export in Node; importing only pure data
  (`@guia-la/ui/src/theme/presets` and `@guia-la/core/identity`) avoids pulling
  in `react-native` during SSR.
- `brand-colors:check` forbids color literals in `apps/app/src/`; every color
  in components and `+html.tsx` comes from `themePresets` / `useTheme()`.
- `i18n:check` requires identical keys and placeholders across all 6 locales.
