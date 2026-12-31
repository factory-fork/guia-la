# Spec: desktop layout (issue #286)

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  - Phone below 768 px (unchanged), medium from 768, wide from 1024.
  - Page content at most 1200 px, running text at most 640 px.
  - Home from 1024: drawing left; next boats, river strip and weather right,
    all visible at 1440 x 900 without scrolling. Kinds in a wrapping grid and
    starter places in a grid below.
  - A place's page from 1024: pictures left, staying in view while the text
    scrolls when the window fits them; everything else right.
  - Tab follows what the eye reads; a focus ring everywhere; hover feedback
    on the links, tiles and cards of these two pages.
  - No sideways scroll; no box moves when JavaScript starts.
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

- From 768 px the list is a grid. Every card has its photo on top, then kind,
  name, summary and heart. No card is featured by scrolling.
- From 1024 px the destination's drawn map stays beside the list. Pointing at a
  card, or focusing it, makes its dot larger. A destination with no drawing has
  no map there: loading the street map would contact OpenFreeMap before the
  visitor opens a map, which the privacy page does not allow for.
- Search and the kinds wrap, at the page's width.
- The map page, the empty and saved states and the privacy page keep to the
  shared widths.
- The exported HTML is right at every width before the code runs.
- On a phone the list looks, behaves and sounds as before.
