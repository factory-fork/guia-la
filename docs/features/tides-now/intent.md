# Intent: tides-now

- **Problem:** The tides page lists the day's highs and lows, but a reader cannot see where the present moment falls in that list, nor whether the water is rising or falling now. A table of turns does not say what the water is doing between two of them.
- **Outcome:** The day's list carries one quieter line at the present time, in the destination's time zone, saying "Now, rising" or "Now, falling" when the next turn is known, and only "Now" with the time when it is not. It moves as the host's clock ticks.
- **Affected users and systems:** Visitors reading the tides page; the tides widget (`packages/widgets/tides`), its six locales and its manifest. No API, contract or app change.
- **Constraints:**
  - No height for now, no interpolation and no drawn curve: a table of highs and lows does not say how high the water is in between.
  - No new dependency; no API or contract change.
  - The time is the destination's (`view.timezone`), never the phone's, and 24 hours like the other rows.
  - `now` is the API's time from the host; while it is null there is no line, as with the next-tide band.
  - No timer is added: the line follows the `now` the app already ticks.
  - Theme tokens only, WCAG AA contrast in both color schemes, and room for long German text on a 320 px phone with large text.
  - A screen reader reads it as one list item, in order, with the time and the direction.
  - Only the table view changes; the curve view and the band stay as they are.
- **Open questions:** None.
