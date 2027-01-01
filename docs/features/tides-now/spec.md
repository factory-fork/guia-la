# Spec: tides-now

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. In the table view, when `now` is not null, the list of tides has one extra item with `testID="tide-now"` and `role="listitem"`. It is placed immediately before the first tide whose instant is after `now`, or after the last tide when no tide is left.
  2. The item shows the clock time of `now` in `view.timezone` (24 hours, `HH:mm`, the same shape as the tide rows) and a direction:
     - the first tide after `now` is a high: `widgets.tides.next.nowRising`;
     - it is a low: `widgets.tides.next.nowFalling`;
     - no tide is left and `view.nextDayTide` has a turn: rising for a high, falling for a low;
     - no tide is left and no next-day turn is known: the opposite of the last tide (after a high the water falls, after a low it rises);
     - the turn is not known (null), or it is the same as the turn of the last tide before `now` (the table leaves out the tide between them): `widgets.tides.next.nowOnly`, with the time and never a guess.
  3. At the exact minute of a tide, that tide is not ahead: the item follows it and its direction comes from the following turn.
  4. When `now` is null, or falls on another day than the table's in the destination's zone (a wrong clock), there is no item at all.
  5. The item looks unlike a tide row and quieter than the highlighted next row: a thin rule in a theme color with the text under it, no filled background, muted text. It uses theme tokens only, keeps WCAG AA contrast in both color schemes, and wraps for a long German label on a 320 px phone with large text.
  6. A screen reader reads it as one list item, in order, with the time and the direction.
  7. New keys `widgets.tides.next.nowRising`, `nowFalling` and `nowOnly` exist in `en`, `pt-BR`, `es`, `fr`, `nl` and `de`, declared in the widget manifest.
  8. The curve view, the next-tide band and their behavior are unchanged.
  9. No timer is added: the item follows the `now` prop the host already ticks.
- **Design:**
  - `packages/widgets/tides/src/view.ts`: `formatClock(at, timeZone, locale)` formats an instant as `HH:mm` with `hourCycle: "h23"` in the destination's zone; `localDateOf(at, timeZone)` gives its day, to compare with the table's.
  - `packages/widgets/tides/src/tides-panel.tsx`: `Table` finds the first tide after `now` and inserts a `NowLine` there or at the end; `NowLine` reads the direction from that tide, `nextDayTide` or the last tide and renders the rule, the time and the label.
  - `packages/widgets/tides/src/manifest.ts` and `locales/*.json`: the three keys.
- **i18n:** `nowRising` / `nowFalling` / `nowOnly` in six locales, using the words each language already uses for rising and falling (e.g. pt-BR "Agora, enchendo" / "Agora, vazando" / "Agora").
- **Flags:** None.
