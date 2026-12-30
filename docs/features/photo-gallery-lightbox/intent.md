# Intent: place photo gallery captions and lightbox

- **Problem:** place photos appear side by side with `alt` text and author credit,
  but have no optional visible `caption`, cannot be opened larger on demand, do
  not expose an accessible keyboard lightbox, and do not honor
  `prefers-reduced-motion` (remaining code gaps of issue #223).
- **Outcome:** each place photo can carry an optional localized `caption`
  (distinct from `alt`), opens in an accessible lightbox dialog that loads the
  large `<img>` only while open, supports full keyboard navigation and focus
  return, shows an honest offline note when offline, and honors
  `prefers-reduced-motion` on web and native.
- **Affected users and systems:** place detail visitors on web and native
  (`apps/app/src/components/place-photos.tsx`,
  `apps/app/src/app/[locale]/places/[slug].tsx`), shared photo schema
  (`packages/core/src/domain.ts`), checked-content validation
  (`packages/contracts/src/checked-content.ts`), reduced-motion hook
  (`apps/app/src/hooks/use-reduced-motion.ts`), and all six UI locale catalogs.
- **Constraints:** keep `MAX_PLACE_PHOTOS = 2` unchanged until the owner
  decides the photo limit (#223); no new npm dependencies or lockfile changes;
  all UI strings in all six locales (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`,
  D-14); zero raw color literals outside `packages/ui/src/theme/`; do not touch
  `privacy.tsx`, `bottom-bar.ts`, `.github/workflows/`, or visual baselines;
  every photo keeps its author credit/license and optional `sourceUrl` (D-30).
- **Open questions:** owner decision on whether `MAX_PLACE_PHOTOS` should stay
  at `2` or be raised (#223).
