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
  5. Keyboard users can reach the same details; focus stays stable and
     reduced-motion preferences are respected (no size animation needs no
     special case).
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
    closed) counts as the **largest known** compact height. Learning the real
    value can only lower later compact tops and later borders, never raise
    them or flip the choice back to an earlier card.

- `pickFeatured({ tops, scrollY, viewport, range, current }) -> index`
  - `n <= 1`, `range <= 0` or `scrollY <= 0` -> `0`.
  - `line = min(0.25 * viewport, tops[0])`.
  - Natural border of card `k` is `tops[k] - line`.
  - `end = range - min(8, range / 4)`.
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
  - `range` must not change with the featured card. The drawn page gets longer
    or shorter by the difference between the two cards at every switch, and
    the borders near the end follow `range`: fed the drawn range, the choice
    can flip back and forth without any scrolling. The caller therefore passes
    a range that stays the same whichever card is large, and that is no longer
    than the shortest drawn one, so the last card stays reachable.
  - Overscroll (negative `scrollY`, or beyond `range`) is safe and stays
    within the list.

## Position guarantee

When the featured card switches from `k - 1` to `k`:

1. Card `k - 1` closes and card `k` opens. Card `k` grows **upward** into the
   room the other card freed: its bottom edge and everything below it stay put,
   except for the difference between the two cards' `(large - compact)`
   heights. The page never writes `scrollTop` to compensate, because that stops
   a finger's momentum on iOS.
   Scrolling back up is the mirror image: card `k` closes and card `k - 1`
   opens. Card `k - 1` keeps its **top** and grows downward, so its own bottom
   edge does move, by its whole extra height. What stays put, except for the
   same difference, is the bottom edge of the closing card `k` and all below
   it.
2. This is not zero movement: the card's **name still moves up by about the
   height of the summary** that appears above it. We do not claim zero; the
   simulation test bounds the bottom-edge movement and the PR reports the
   measured name movement.
3. The browser's own scroll anchoring is turned off (`overflow-anchor: none` on
   the scrolling list) so it cannot move the page a second time.
4. The choice depends only on the scroll offset, the compact positions and
   page measures that do not change with the featured card (see `range`), never
   on where the cards are drawn at that moment. A switch therefore cannot cause
   another switch by changing a drawn position.
5. There is no size animation, so reduced motion needs no special case.

## i18n

No new strings expected. If any are needed, add all six locales (`en`, `pt-BR`,
`es`, `fr`, `nl`, `de`) per D-14.

## Flags

No contradiction with `SPEC.md` or `planning/decisions.md`. No dependency or
lockfile change (D-24 stop list). Static export requirement matches the
existing non-virtualized list.
