# Plan: desktop layout (issue #286)

## Part 1: shared widths, home and a place's page

- **Files that change:**
  - `packages/ui/src/layout/` (new), `packages/ui/src/index.ts`
  - `apps/app/src/app/+html.tsx`, `hooks/use-wide-screen.ts`
  - `apps/app/src/app/[locale]/index.tsx`, `places/[slug].tsx`,
    `components/site-header.tsx`
- **Order of work:** failing tests, then the module; failing e2e spec, then
  the pages.
- **Tests that prove it:** `packages/ui/src/layout/layout.test.tsx`,
  `apps/app/src/components/layout-shell.test.tsx`,
  `apps/app/e2e/desktop-layout.spec.ts`.
- **Risks and the riskiest step:**
  - react-native-web writes plain style objects inline, so a width that a
    query changes needs `!important`.
  - The home title and the back button now come before their pictures in the
    page, so that Tab reaches them first. They look the same.
  - The header's links still appear only once JavaScript runs, as before.
- **Rejected options:** `useWindowDimensions` for the layout (the page would
  jump after it loads); a separate stylesheet file (one more request, and one
  more file for the offline copy).

## Part 2: boats, tides, weather and moto-taxi

- **Files that change:** `apps/app/src/widget-hosts/` (boats, tides),
  `packages/widgets/` (tides, transport, local-services),
  `apps/app/src/app/[locale]/weather.tsx` and the weather components.
- **Splits:** boats, tides and weather from 1024; moto-taxi from 768.
- **Tests that prove it:** `apps/app/e2e/desktop-widgets.spec.ts`.

## Review fixes

- Rings in the language menu and on photo buttons, the forecast's place on
  home and weather, hover feedback, the strip's gaps, and the shared
  stylesheet styling only its own marks.
- **Tests that prove it:** `apps/app/e2e/desktop-review.spec.ts`,
  `packages/ui/src/layout/layout.test.tsx`,
  `apps/app/src/components/place-photos.dom.test.tsx`.
- The last review: whole focus rings on cards and chips, a pin that goes out
  with the focus, a map that fits low windows, a mouse's answer on a place's
  card and none on a button that waits, no gap on home without a forecast, and
  one or two drivers beside the drawing. Then rings in two tones, a short list
  level with its map, a forecast card that splits only with room for its
  numbers, and dots that lie over every link's 44 px, so near ones each open
  their own place.
- **Left out:** both navigations in the exported page. It needs
  `apps/app/src/components/site-header.dom.test.tsx` to change.

## Part 3: the places list and its map

- **Files that change:** `packages/ui/src/layout/`, `places/index.tsx`,
  `privacy.tsx`, `places-top.tsx`, `still-map.tsx`, and marks in
  `packages/widgets/places/src/map.tsx`. In
  `use-featured-card.ts` only two leftovers of #295 change: a movement is
  dropped when the list becomes another one, and when reduced motion is turned
  on.
- **Tests that prove it:** `apps/app/e2e/desktop-places.spec.ts`, every test of
  `places-scroll.spec.ts` with its code unedited, and for the dropped movements the new ones
  in `apps/app/src/components/featured-card.dom.test.tsx`.
- **Risks:**
  - The map beside the list is a CSS grid on the page's box, not `Columns`:
    the list measures that box through its own parent.
  - The dots are links only from 1024 px, once the page runs, and then only for
    a mouse or a finger: the cards already link to every place, so the dots
    stay out of the Tab order and are hidden from screen readers.
  - Rejected for now: the grid of equal cards (see `spec.md`).
