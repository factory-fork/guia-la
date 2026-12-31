# Spec: desktop layout (issue #286)

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  - Phone below 768 px (unchanged), medium from 768, wide from 1024.
  - Page content at most 1200 px, running text at most 640 px.
  - Home from 768: drawing left; next boats, river strip and weather right.
    All are visible at 1440 x 900 without scrolling. Kinds in a wrapping grid
    and starter places in a grid below. The forecast's place beside the river
    is there from the first paint, so the river does not change width when the
    forecast arrives or fails.
  - Boats from 1024: the drawing and the next departure left, the timetables
    right. Tides from 1024: the drawing and the next tide left, the curve or
    table and the weather right. Weather from 1024: the sky left, the rest
    right. Moto-taxi from 768: the drawing left, the filter and the text
    right, and the drivers in a grid below. Its drawing has no phone lip from
    768.
  - A place's page from 1024: pictures left, staying in view while the text
    scrolls when the window fits them; everything else right.
  - Tab follows what the eye reads; a focus ring that shows everywhere; hover
    feedback on the links, buttons, tiles and cards.
  - No sideways scroll; no box of a page's own content changes place or width
    when JavaScript starts. The navigation is the exception: the exported page
    has the phone's bottom bar, and from 768 the header's links replace it
    once JavaScript runs.
- **Design:** `packages/ui/src/layout` holds the numbers (`LAYOUT`), one
  stylesheet built from them (`layoutCss`, put in the exported shell by
  `+html.tsx`) and small views that mark themselves with data attributes.
  CSS alone arranges them, so the exported page is already wide. Native
  ignores the marks. The offline copy keeps the stylesheet because it is in
  the page. No Content-Security-Policy is set that an inline style would
  break.
- **i18n:** no new strings.
- **Flags:** none found against SPEC.md or the decisions.

## Part 3: the places list and its map

- The list is one column at every width, and features its cards by scrolling
  as before (`docs/features/feature-on-scroll`).
- From 768 px the column is at most 640 px. The title, search and kinds use the
  page's width, and the kinds wrap.
- From 1024 px the destination's drawn map stays beside the list, fitted to the
  window's height. The featured place's dot is larger, so scrolling walks over
  the map, and so is the dot of a pointed or focused card. The change fades, but not with reduced motion. A destination with no
  drawing has no map there: loading the street map would contact OpenFreeMap
  before the visitor opens a map, which the privacy page does not allow for.
- When the map page falls back to the drawing, the drawing stays beside its
  list from 1024 px.
- The map page, the empty and saved states and the privacy page keep to the
  shared widths.
- The exported HTML is right at every width before the code runs.
- On a phone the list looks and behaves as before.

A grid of equal cards from 768 px, with no featuring there, was built and
waits for the owner. Six tests of `places-scroll.spec.ts` guard featuring on
wide windows, an approved feature, and only the owner can change that. The grid
is kept on branch `wide-places-grid-option`.
