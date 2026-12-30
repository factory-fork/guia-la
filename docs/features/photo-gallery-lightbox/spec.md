# Spec: place photo gallery captions and lightbox

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Optional localized `caption` on `placePhotoSchema`.**
   - Same schema shape as `alt`:
     `z.partialRecord(localeSchema, z.string().trim().min(1)).refine((c) => Object.keys(c).length > 0, "at least one locale").optional()`.
   - When `caption` is present on a checked content photo, `parseCheckedContent`
     requires an entry in the destination's `defaultLocale`.
   - `checkedPhotoSchema` inherits `caption` from `placePhotoSchema`;
     `siteContent()` strips only `permissionOn` via `placePhotoSchema.strip().parse()`.
   - `packages/contracts/src/place.ts` and `openapi.json` do not expose
     `placePhotoSchema` and are unchanged.
   - `MAX_PLACE_PHOTOS` remains `2` pending owner decision (#223).
2. **Visible caption distinct from `alt`.**
   - Resolve `caption` in visitor locale, falling back to `defaultLocale`, then
     the first available locale entry. Never fall back from `caption` to `alt`.
   - Render the resolved caption cleanly on the photo card (below the image, on
     `colors.surface` for readable contrast) and inside the lightbox dialog.
   - When a photo omits `caption`, render no caption element.
3. **Accessible on-demand lightbox.**
   - Each photo card provides a `Pressable` trigger
     (`testID="place-photo-open-<index>"`, localized `accessibilityLabel`).
     The credit/source link pill stays outside the trigger so no interactive
     element is nested inside another.
   - When closed, neither the lightbox dialog nor the large lightbox `<img>` is
     mounted in the DOM, keeping initial page render light.
   - When open, render a `Modal` (`animationType={reducedMotion ? "none" : "fade"}`)
     with `role="dialog"`, `aria-modal="true"`, localized `aria-label`, the large
     `<img>` (`data-testid="place-photo-lightbox-image"`), optional caption,
     author credit/license (and `sourceUrl` link when present), photo counter
     when `photos.length > 1`, and visible Close / Previous / Next buttons with
     minimum touch size `MIN_HIT_TARGET`.
   - Keyboard: `Escape` closes; `ArrowLeft` / `ArrowRight` step across photos
     when `photos.length > 1` (wrapping around). Opening moves focus to the
     close button; closing returns focus to the triggering button.
   - Offline honesty: optional `offline` prop (passed `state.offline` from
     `apps/app/src/app/[locale]/places/[slug].tsx`) shows a localized note
     inside the lightbox explaining that saved photos appear offline and others
     load when back online.
4. **Reduced motion.**
   - Add SSR-safe `apps/app/src/hooks/use-reduced-motion.ts`: returns `false`
     during SSR; on web reads `window.matchMedia("(prefers-reduced-motion: reduce)")`
     and listens for `change`; on native reads
     `AccessibilityInfo.isReduceMotionEnabled()` and listens for
     `reduceMotionChanged`.
   - Lightbox `Modal` uses `animationType="none"` when reduced motion is enabled
     and `"fade"` otherwise. Gallery `ScrollView` sets `scrollBehavior: "auto"`
     on web when reduced motion is enabled and `"smooth"` otherwise.
5. **i18n (D-14) and tokens.**
   - Add `places.photoOpen`, `places.photoDialog`, `places.photoClose`,
     `places.photoPrev`, `places.photoNext`, and `places.photoOfflineNote` to
     all six locale JSON files (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`).
   - All colors come from `@guia-la/ui` theme tokens (`colors.bar`,
     `colors.onBar`, `colors.surface`, `colors.text`, etc.).

## Open owner item

- Issue #223 stays open (`Addresses #223`) until the owner decides the
  `MAX_PLACE_PHOTOS` limit (currently `2`).
