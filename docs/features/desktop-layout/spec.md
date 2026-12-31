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
