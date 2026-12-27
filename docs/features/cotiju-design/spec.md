# Spec: the cotiju.app design

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Theme.** Five more color roles (`soft`, `highlight`, `onHighlight`, `bar`,
   `onBar`) in every preset, held to the AA floor. A preset may name a web font.
   Cotijuba's is Manrope (OFL), a file of the site, so no font service hears of
   a visit. Phones keep their system font.
2. **Bottom bar (#218).** Today, Places, Boats, Moto-taxi, under every page that
   has a language. It has its own room, so it covers nothing. A link is left out
   where the destination doesn't have that page.
3. **Home (#219), `/<locale>`.** The drawn map with a few beaches on it, the
   next boat each way, the rest of the day on the river, and places to start.
   The language picker stays at `/`.
4. **Only what was published.** The strip marks the highs and lows of the tide
   table and draws nothing between them. The station is named, with "not for
   navigation". A boat too close to the last named one shows no time.
5. **Failure.** Boats that don't load say so and offer to try again; the tide is
   an extra there and is left out in silence, as its own page explains it.
6. **Drawn map.** Our own drawing, from the coastline and main roads of
   OpenStreetMap, with its credit. It knows the coordinates of its edges, so a
   pin is the place's own position. At 22 KB it is part of the offline copy that
   a first visit saves.
7. **Drawings instead of missing photos.** A place without a photo shows the
   drawing of its kind.

## i18n

New `nav` and `home` strings in all six catalogs.

## Differences from the drawings

- The tide is not a curve (requirement 4).
- The weather card waits for a source (#228).
- The page background keeps its earlier warm white. The splash screen in
  `app.config.ts` must match it, and changing that file starts store builds.

## Known limits

- The API lists 20 departures at most, both ways together. If 20 boats left one
  way before the next one the other way, home would leave that way out until
  it asks again. The real timetable alternates, about 11 each way a day.
- What is next and how long is left are counted from the API's own time
  (SPEC.md 9), read fresh when a page opens. The phone only counts how long ago
  that was. When its clock is changed or it slept, the page asks for the time and
  the boats again. While the
  API's time is unknown, the times show and nothing is counted.
- On a wide screen the links stay in the bottom bar. #218 also asks for them at
  the top there; that comes with the wide-screen layout, and #218 stays open.
