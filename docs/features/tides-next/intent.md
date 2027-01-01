# Intent: tides-next

- **Problem:** On the tides page (`packages/widgets/tides/src/tides-panel.tsx`) the next-tide band only shows the next high or low of the current local day. After the day's last tide it says when that tide was, with no tide to look forward to, although the same published table usually covers the next day too. The note naming the table's station sits below the list, far from the time the band highlights.
- **Outcome:** After the day's last tide the band shows the first tide of the next local day from the same published table, says it is tomorrow, and counts down to it with its height and time. The band also carries a short line naming the station the times are for, next to the time. When the table does not cover the next day (month or year end), or an older answer has no next-day tide, the band keeps the current behaviour.
- **Affected users and systems:** Visitors reading the tides page; the tide API (`apps/api/src/tides.ts`, `apps/api/src/routes/v1/tides.ts`), its contract (`packages/contracts/src/tides.ts`), and the tides widget (`packages/widgets/tides`). Six widget locales gain the new "tomorrow" string.
- **Constraints:**
  - One optional field on the table answer, so an old saved answer still parses.
  - No date arithmetic on the phone's clock in `view.ts`; the server supplies the instants and local times.
  - The answer expires at its validity (`meta.valid_until` / series end); nothing is shown past it.
  - The next-day tide comes from the same published table and only when that table covers the next day.
  - Time is the destination's, never the phone's. Never say it is safe to swim or sail.
  - No new dependency; small edits; home page, curve view, timeline and visual baselines are out of scope.
- **Open questions:** None.
