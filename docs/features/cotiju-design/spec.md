# Spec: the cotiju.app design

- **Intent:** [intent.md](intent.md)

## Requirements

1. **Theme.** Six more color roles (`soft`, `highlight`, `onHighlight`, `next`,
   `bar`, `onBar`) in every preset, held to the AA floor. A preset may name a web font.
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

8. **Boats (#226).** The next boat, large, the island's own first, with the
   next one back. Then a switch of routes, named by where the boat leaves, and
   the open route's day: the boats that have left folded into one line, the next
   one marked, the last one named. The week is behind its own tab. Operator,
   days, validity, changes, source and checked date stay on the page.
9. **Tides (#227).** The next high or low, large, with the time left and its
   height, then the day's list, where the table holds, and its credit. "Rising
   until" and "falling until" follow from the turn itself; no height between
   two turns is given or drawn.
10. **A page left open.** The time left stays current. A boat moves to the ones
    that have left at its own instant. Every read runs again when the
    destination's day changes, and the next boats also when the list runs out.
    The API still decides which day a boat belongs to.

## i18n

New `nav` and `home` strings in all six catalogs, and strings for the boats and
tides pages in those widgets' own catalogs. The Transport page is now "Boats".

## Differences from the drawings

- The tide is not a curve (requirement 4).
- The boats page has no fares tab until fares are checked (#226 keeps the
  question), and the tides page has no list of coming days, because the API gives
  today's table.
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
  API's time is unknown, the times show and nothing is counted. One thing still
  goes by the phone then: a saved tide table is not shown past its own day.
- On a wide screen the links stay in the bottom bar. #218 also asks for them at
  the top there; that comes with the wide-screen layout, and #218 stays open.
