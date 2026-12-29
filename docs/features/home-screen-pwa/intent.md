# Intent: home screen install and update notice

- **Problem:** visitors can save the guide offline (#210), but adding it to a
  phone's home screen shows no destination name, icon, or color, opens inside
  browser bars, never offers to add it, and gives no notice when a newer
  version of the guide is ready.
- **Outcome:** each destination's web export ships its own Web App Manifest and
  generated PNG icons, opens standalone, offers to add itself after light use
  (permanently silenced if refused, with step-by-step instructions on iPhone),
  and shows a small notice when an updated service worker is waiting.
- **Affected users and systems:** web visitors on Android, iOS Safari, and
  desktop browsers; the web export pipeline (`tools/offline/`), HTML shell
  (`+html.tsx`), service worker lifecycle (`tools/offline/sw.js`,
  `apps/app/src/lib/offline-worker.ts`), root app shell (`_layout.tsx`), and
  all six UI locale catalogs. Native apps are unchanged.
- **Constraints:** no new npm dependencies or lockfile changes (pure Node PNG
  generation); no push notifications; colors come from theme tokens (no raw
  literals outside `packages/ui/src/theme/`); all UI strings in all six locales
  (D-14); never force-reload an open page without user action; placeholder
  geometric icons derived from destination theme tokens until final artwork
  from #216 lands.
- **Open questions:** final illustrated destination app icon artwork from #216;
  whether the privacy page wording (owner-approved, `CHANGED_ON`) should
  mention the on-device install-offer dismissal flag in a later owner-approved
  update.
