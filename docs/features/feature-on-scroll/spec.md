# Spec: feature each place in turn as visitors scroll through the places list

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. One place at a time uses the existing featured layout (`large` in
     `PlaceCard`) with the same photo and details as the first card today.
  2. Every place can become featured, including the last place and places in a
     filtered list, with no tap needed.
  3. The list keeps its order. Tapping a card still opens its place page.
  4. Scrolling down and up works on touchscreens and desktop. No `scrollTop`
     writes, no flicker, no forced stop of the scroll.
  5. Keyboard users can reach the same details and focus stays stable. On the
     web the change between two cards is one timed movement of about 280 ms
     (issue #284, asked for by the owner): what one card gives, the other
     takes. The change is instant, as before, in the phone apps, with reduced
     motion on, when a mouse points at a card, when the keyboard made it (so
     the page scrolls to the card's final size), for another list (search,
     kind, saved), for another width, and on a page that scrolls less than
     `leastRange`.
  6. Static HTML and the page before JavaScript wakes up look as today: first
     card featured, every place link present.
  7. No new dependency, no hardcoded user-facing string.

## Selection function (`apps/app/src/lib/featured-card.ts`)

Pure module, no React import, no DOM or window access. It takes compact
positions and scroll metrics, never the drawn position of the featured card.

- `compactTops({ firstTop, heights, gap }) -> number[]`
  - `tops[0] = firstTop`.
  - `tops[k] = tops[k - 1] + height[k - 1] + gap`.
  - An unknown compact height (`undefined`, the first card before it has ever
    closed) counts as the largest known compact height. This estimate is not an
    upper bound. The hook keeps using it after the real height is known, until
    the list or the width of the cards changes, so the borders cannot move
    while the visitor scrolls.

- `pickFeatured({ tops, scrollY, viewport, range, current }) -> index`
  - `n <= 1`, `range <= 0` or `scrollY <= 0` -> `0`.
  - `line = min(0.25 * viewport, tops[0])`.
  - Natural border of card `k` is `tops[k] - line`.
  - `end = range - min(8, range / 4, max(0, range - (n - 1)))`: the last card
    opens a little before the end, but each switch keeps at least one px of
    scroll where the range has that much.
  - `step = min(64, end / (n - 1))`.
  - `border[k] = min(natural[k], end - (n - 1 - k) * step)`.
  - Borders are positive (for the later cards), rising and reachable, so the
    last card is featured at the end of the page however short the scroll is
    (for example a page that scrolls only 40 px still reaches every index).
  - `raw` is the last `k` with `border[k] <= scrollY`, else `0`.
  - Clamp `current` into the list. `raw >= current` returns `raw` (going down
    switches immediately at the border).
  - Going up (`raw < current`): keep `current` until
    `scrollY < border[current] - min(16, half the distance to the border
    before it, or to 0)`, then return `raw`. This hysteresis stops a few
    pixels of jitter at a border from changing the featured card more than
    once.
  - `range` must not change with the featured card. The borders near the end
    follow it, so a range that changed at a switch could undo that switch
    without any scrolling. The caller therefore passes a range that stays the
    same whichever card is large, and that is no longer than the drawn one, so
    the last card stays reachable.
  - Overscroll (negative `scrollY`, or beyond `range`) is safe and stays
    within the list.

- `leastRange(count) -> px`: `32 * count + 8`, or 0 for one card or none. How
  far a page has to scroll to give each card its turn on a touchscreen.

## Position guarantee

At a switch two neighbouring cards trade their room in place:

1. Going down, card `k - 1` closes and card `k` grows **upward** into the room
   it gives back. Going up, card `k` closes and card `k - 1` grows
   **downward** from its own top edge.
2. Everything outside the two cards stays where it is, except for the
   difference between the two cards' `(large - compact)` heights: 16 px in the
   fixtures, and the browser test allows 20 px.
3. The **photo and the name inside the two cards do move**. That is the
   exchange itself. The PR text says by how much.
4. The code never writes the scroll offset while the visitor scrolls, never
   draws the content shifted, and keeps no reserve above the page. The one
   exception is showing a card that keyboard focus opened.
5. The page never gets shorter at a switch: it keeps at least the height it
   had, with plain room after the last thing on it. So the browser never has to
   move the visitor back, however little the page scrolls. The room is the
   difference between the open card's extra height and the largest one so far
   (16 px at most in the fixtures at 390 px wide, 24 px for the beaches at
   1280 px). When a card opens that is taller than all before it, the page
   grows by that difference once.
6. The browser's own scroll anchoring is off (`overflow-anchor: none` on the
   scrolling list), so it cannot move the page a second time.
7. The movement between the two cards (issue #284) keeps every point above.
   Both cards move on one clock and one easing (`lib/card-movement.ts`), so
   in each frame the room they take together is what it was at the start,
   give or take the difference of their `(large - compact)` heights: at most
   16 px in the fixtures, inside the 20 px of point 2, halfway too. Only the
   two cards are drawn differently; no scroll offset is written. The photo,
   the name and the badge travel from their old box to their new one and the
   summary fades in and out. A switch during a movement starts from what is
   drawn at that moment, and every movement ends at the layout React drew.
   A fast jump over several cards, from the first to the fifth, does not
   only move the two cards at its ends: the cards in between slide too, by
   the distance they used to jump at once. That is accepted. The keyboard
   ends every movement before the page scrolls to the card, also when the
   focused card is the one that stays featured, and so does another width.
   Which card is featured stays a choice of `pickFeatured` over compact
   heights: a card in movement reports no size, and the page's height is
   read as if every card stood still (`use-featured-card.ts`), so nothing
   drawn halfway can move a border. Every size the choice uses is the one
   the browser reports for a card, in whole pixels, the size a moving card
   settles at included. A page a fraction of a pixel wide takes its turns
   like any other. Without the browser's `Element.animate` the change is
   instant.

## Lists that are short or change

- On a touchscreen the page is at least `viewport + leastRange(count)` tall, so
  a list that would fit still scrolls. The room is plain and comes after the
  last thing on the page. Without touch only the room of point 5 above is
  added.
- Without touch, a mouse can point at a card on a list that fits, or that has
  less than one px of scroll for each card, too little to give each its turn.
  The page with its first card large decides, so a taller card opened by
  pointing does not end it. On a page that scrolls further only the scroll and
  the keyboard choose, so cards that pass under a resting mouse do not open out
  of order.
- Another list (search, kind, saved) drops the choice and the room. Another
  width drops the room. Going back to the first
  list does not revive it.
- A card held open by keyboard or mouse is let go at the top, at the end, and
  after a quarter of the scroll range on a short page.

## i18n

No new strings expected. If any are needed, add all six locales (`en`, `pt-BR`,
`es`, `fr`, `nl`, `de`) per D-14.

## Flags

No contradiction with `SPEC.md` or `planning/decisions.md`. No dependency or
lockfile change (D-24 stop list). Static export requirement matches the
existing non-virtualized list.
