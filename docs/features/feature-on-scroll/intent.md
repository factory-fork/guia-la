# Intent: feature each place in turn as visitors scroll through the places list

- **Problem:** today the first place in the list gets a large card and every
  other place appears as a compact row. A visitor cannot see the same photo and
  details for another place simply by scrolling; only the first place shows
  the featured layout without a tap.
- **Outcome:** as a visitor scrolls down, the featured layout moves one place
  at a time to the next card reaching the reading position, and scrolling up
  brings earlier cards back into focus. Every place can be featured, including
  the last one and every place in a filtered list. The list order does not
  change, and resizing cards does not shift the reader's position, flicker
  between cards, or stop the scroll. Tapping a card still opens its place page.
  The static exported HTML, and the page before JavaScript wakes up, looks as
  today: first card featured and every place link in the HTML.
- **Affected users and systems:** visitors on touchscreens, desktop, keyboard
  navigation and reduced-motion settings; the places list
  (`apps/app/src/app/[locale]/places/index.tsx`), `PlaceCard`, the new pure
  selection module `apps/app/src/lib/featured-card.ts`, and the feature notes
  and tests.
- **Constraints:**
  - Quote and satisfy issue #259; the owner's words are below.
  - No new npm dependency or lockfile change (D-24 stop list).
  - No new user-facing text expected; any new string would need all six locales
    (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`) per D-14.
  - Keep changes to `places/index.tsx` as small as possible. Do not copy the
    work of open PRs #264 (search in the address), #262 (header) or #263
    (photo gallery), and do not touch `places-top.tsx`, `use-kind.ts`,
    `place-photos.tsx` or `places/[slug].tsx`.
  - No visual baseline updates; if a baseline would change, name it in the PR.
  - The featured choice is a pure function of the scroll offset and compact
    card positions; never the cards' drawn positions, never React.
  - No size animation, so reduced motion needs no special case. (Changed on
    31 December 2026: the owner asked for the change to move, issue #284.
    See requirement 5 and position guarantee 7 of the spec.)
  - Never write `scrollTop` to compensate for a height change: that stops a
    finger's momentum on iOS. Turn off the browser's own scroll anchoring
    instead.
  - "Does not shift the reader's position" means: at a switch the two cards
    trade their room in place, and everything outside them stays within the
    small difference of their heights. The photo and the name inside the two
    cards may move (design decision of 30 December 2026, by the agent that
    prepared the goal; the owner judges it in the preview).

## Owner's words from issue #259

> Today the first place gets a large card and the rest appear as compact rows.
> A visitor should be able to see the same level of detail for every place
> simply by scrolling.
>
> ## How it should feel
>
> Start with the first card featured. As the visitor scrolls down and the
> second place reaches the reading position, expand it in place and return the
> first to its compact layout. Continue through the list. Scrolling back up
> should bring earlier cards back into focus.
>
> ## Done when
>
> - [ ] One place at a time uses the existing featured layout, with the same
>   photo and details available to the first card today.
> - [ ] Every result can become featured, including the last one and places in
>   a filtered list. No tap is needed to reveal the preview.
> - [ ] The list keeps its order. Resizing cards does not shift the reader's
>   position, flicker between cards, or force the scroll to stop.
> - [ ] Scrolling in either direction works on touchscreens and desktop.
>   Tapping a card still opens its place page.
> - [ ] Keyboard users can reach the same details. Respect reduced-motion
>   preferences and keep focus stable.
>
> Related to #221. Separate follow-up outside PR #243.

- **Open questions:** none. The initial constants in the selection function
  (0.25 of the viewport, 8 px end margin, 64 px step cap, 16 px hysteresis) are
  a starting point; if the tests show better values, change them while keeping
  the same behaviour properties and update `plan.md` in the same commit.
