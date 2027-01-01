# Plan: feature each place in turn as visitors scroll through the places list

## Files that change

- `docs/features/feature-on-scroll/{intent.md,spec.md,plan.md}` — these notes.
- `apps/app/src/lib/featured-card.ts` — new pure module (`compactTops`,
  `leastRange`, `pickFeatured`); type-checking stubs land with the red tests, the behaviour
  lands in the next commit.
- `apps/app/src/lib/featured-card.test.ts` — new unit and simulation tests.
- `apps/app/src/hooks/use-featured-card.ts` — new hook: measures the page,
  calls `pickFeatured`, and returns the featured index with the props for the
  ScrollView, the list View and each card. Its tests are beside it.
- `apps/app/src/components/place-card.tsx` — passes `onLayout`, `onFocus` and
  `onPointerEnter` to its outer View, and draws the picture in one place of the
  tree, so a switch keeps the same link and image. Since issue #284 it also
  gives the movement two refs, and a card that is closing keeps its summary
  until its movement ends, hidden from assistive technology all that time.
- `apps/app/src/lib/card-movement.ts` and `apps/app/src/hooks/use-card-movement.ts`
  — the movement between the two cards (issue #284): the frames from one
  layout to the other, and the hook that measures a card and plays them.
- `apps/app/src/components/featured-card.dom.test.tsx` — the page's DOM tests.
- `apps/app/src/app/[locale]/places/index.tsx` — wiring only: call the hook and
  spread its props. Do not copy #264, #262 or #263 and do not touch
  `places-top.tsx`, `use-kind.ts`, `place-photos.tsx` or `places/[slug].tsx`.
- No locale files expected (no new user-facing text). No new dependency or
  lockfile change.

## Order of work (failing tests first — D-15)

1. Write these notes and `featured-card.test.ts` with the smallest typed stubs
   in `featured-card.ts` so the import and type check pass. Run the targeted
   test and commit the failing tests before any implementation.
2. Implement `compactTops` and `pickFeatured`; run
   `pnpm exec vitest run --project app apps/app/src/lib/featured-card.test.ts`
   green. Done: names and constants are the ones first proposed.
3. Wire `places/index.tsx` (small change) and add DOM/integration tests for
   the list, static HTML, filtered lists, keyboard/focus and reduced motion.
   Measure the compact heights of the cards and feed compact tops, scroll
   offset, viewport and range to `pickFeatured`; never feed drawn positions
   and never write `scrollTop`. Do not pass the drawn page's range as it is:
   it can change at a switch (see Risks).
4. Evidence: from the real page at phone size 390 x 844, pt-BR, capture
   `1-top.png`, `2-middle.png`, `3-end.png`, `4-filtered.png`; measure in the
   browser over a slow scroll down and up how far the featured card jumps on
   screen and how often the featured card changes; report the numbers in the
   PR. Name any visual baseline that would change; do not update baselines.
5. Run `./scripts/check.sh` and relevant `pnpm check:ci` steps; quote verbatim
   outputs in the PR evidence.

## Position guarantee (what we do and do not claim)

- Switching from card `k - 1` to `k` closes `k - 1` and opens `k`. Card `k`
  grows **upward** into the room the other freed. Scrolling back up, card
  `k - 1` keeps its top and grows **downward** into the room card `k` frees.
- Everything outside those two cards stays put, except for the difference
  between their `(large - compact)` heights.
- The photo and the name inside the two cards move. We do not claim otherwise:
  the browser test measures it and the PR text reports it.
- The hook never writes `scrollTop` to compensate, because that stops a
  finger's momentum on iOS, and it never draws the content shifted.
- The page never gets shorter at a switch (next section), so the browser has no
  reason to move the visitor back.
- `overflow-anchor: none` on the scrolling list turns off the browser's own
  scroll anchoring so it cannot move the page a second time.
- The choice depends only on scroll offset, compact card positions and a page
  range that does not change with the featured card, never on drawn positions,
  so a switch cannot cause another switch.
- Since issue #284 the two cards move (see "How the cards move" below). A
  card in movement reports no size, and the page's height is read as if
  every card stood still, so the choice still sees settled sizes only.

## How the hook measures and chooses

- **Compact heights** are kept by place id, for one width of the compact cards,
  and outlive the list. The browser reports a card only when its own size
  changes, so a card that stays in another list, or keeps its width when the
  window changes, is never reported again. A compact card with another width
  drops them all; every compact card then reports its new size. A size counts
  whichever list its handler belongs to: the exported page holds the whole
  list, and the address filters it just after the page wakes up.
- **When it chooses:** on every scroll, size and new list, but only once each
  card except the large one has a height. The last missing height therefore
  makes the choice, without another scroll.
- **The large card** may never have been measured compact. The first time it is
  needed, it gets the largest known height as an estimate, and keeps it until
  the list or the width of the cards changes. If the real height is taller, the
  borders do not move and the choice does not flip back. If it is lower, as for
  the first card of the fixtures (96 px, counted as 112 px), the later cards
  open that much later.
- **Tops of the list and its first card:** the last ones reported. A new list
  does not wait for them, since they are often not reported again.
- **Page height:** the hook has a ref on the column that holds the whole page.
  When the choice changes it reads the column's height, and the content gets the
  largest height read so far as its minimum height, in the same render that
  switches the cards. What is missing is plain room at the end. The column does
  not contain that room, so it cannot feed back. Another list or another width
  starts over.
- **Range:** the smallest `content - viewport` seen since the ids, the width or
  the viewport height changed, and since the page was last at its top. The last
  part is needed because the page also grows by itself: the offline panel under
  the list appears after the first measurement. Without it a short list that
  fitted for a moment kept a range of 0 and never left its first card. At the
  top the first card is featured whatever the range is, so starting over there
  cannot flip a card.
- **Another list** (search, kind, saved) starts at its first card, then chooses
  again from the current offset. The old choice is dropped while drawing, so
  going back to a list does not revive it.
- **Touchscreens:** the content gets a minimum height of the viewport plus
  `leastRange`, set once the viewport is measured. It is a plain style that does
  not depend on the measured content, so it cannot feed back into the choice.
- **Keyboard:** focus with `:focus-visible` on a card's link or favorite button
  features that card and holds it until the visitor scrolls 96 px away from
  where the focus left the page, or a quarter of the scroll range if that is
  less, or reaches the top or the end. One frame after the focus the card is brought
  fully into view with `scrollIntoView({ block: "nearest" })`. This is the only
  place where the page moves itself. Focus from a press is ignored. A browser
  that does not know `:focus-visible` is told by the last real `keydown` or
  `pointerdown`; scrolling and pointing do not count.
- **Mouse:** pointing at a card features it only if the page with its first card
  large fits, or scrolls less than one px for each card, too little to give each
  its turn. On a longer range it does nothing: the wheel moves cards under a
  resting mouse, and the browser reports that as pointing too. A taller card
  opened by pointing may make the page scroll a little; that does not count. On
  a touchscreen the page always scrolls far enough, so pointing is off.
- Phones skip the keyboard part: it needs browser calls.

## How the cards move (issue #284)

- **When:** a switch made by scrolling, on the web, with motion allowed and
  `Element.animate` present. Pointing with a mouse, another list, another
  width, the keyboard and reduced motion change at once, as before. So does a
  page that scrolls less than `leastRange`, the room each card gets on a
  touchscreen: there one movement runs into the next, and cards that move
  under a resting mouse change what it points at. The tests for a range of
  1 px and of 250 px failed without this rule.
- **From where:** the hook asks both cards how they are drawn just before the
  choice changes. Halfway through an earlier movement that is a box between
  the two layouts, so a switch during a movement does not jump.
- **How:** React draws the new layout, and before the browser paints, each
  card moves its own box, its link, the photo, the text block, the name and
  the summary from where they were to where React put them. Every part of
  both cards takes 280 ms with one easing, so what one card gives the other
  takes in the same frame. The photo box changes size with the picture cut to
  fill it, so it is never squashed. The link keeps the card's height, so the
  card stays clickable while it moves.
- **A name that wraps:** a long name has two lines closed and one open. Its
  box goes from one height to the other, so the badge and the summary under
  it slide; the words themselves wrap again in one frame.
- **To where:** to the layout React drew. When the movement ends the browser's
  animation is dropped and nothing else is left on the card.
- **Sizes:** a card in movement reports no size to the hook. When it starts
  moving it tells the hook the width and height it settles at, and the
  height replaces its drawn one when the page is measured. The closing card's
  is also stored as its compact height; the opening card's never is. Both are
  in whole px, as the
  browser reports a card in a layout event (`offsetWidth` and
  `offsetHeight`), never a rect, which can be a fraction of a pixel: a size
  of that other kind made every known height look out of date, and on a
  page 411.43 px wide the list stopped after its second card. Both are read
  before the animation starts, because from then on the browser gives the
  size of the first frame. The page's height is read as if every moving
  card stood still. The settled sizes are whole and the rects are not, so
  that sum can be half a pixel short for each moving card; it is rounded up.
  So the choice never sees a size drawn halfway.
- **Interrupted:** a new switch stops the movements of its two cards where
  they are and starts again from there. The card to close is the large one on the
  screen, also when two switches come before one drawing. Every card that is
  still closing starts again with them, or the room of all together would
  change. The end of an earlier movement, which the browser may report late,
  ends nothing that came after it. A moving card that leaves the list stops
  counting before the list reads the height of the page. A
  change at once ends every movement. So does the keyboard, before the
  page scrolls to the card, also when the focused card stays the featured
  one: the page then sees the card at the size it settles at. Another list
  stops every movement, also one that was asked for and not drawn yet, and so
  does turning reduced motion on. Another width stops the movements that play. A move is played once. When the width
  changes mid-movement, the card reports the size it has now instead of
  playing the old move again: its report at the new width came while it
  still counted as moving, and nothing reports it again.

## Tests that prove it

`apps/app/src/lib/featured-card.test.ts`:

- `compactTops`: stacking, and an unknown compact height counting as the largest
  known one. Learning a height that is not the largest only lowers later tops
  and never flips the choice back. A taller one would raise them; the hook's
  tests below show that its estimate prevents this.
- `pickFeatured`: first card at top and overscroll, last card at page end, one
  card, a list that cannot scroll (gives 0), a page that scrolls only 40 px
  reaching every index, a filtered list (including one remaining card),
  clamping a `current` from outside the list, scrolling down then up with
  hysteresis, the shortest page a touchscreen gets, and a few pixels of jitter at every border changing the featured
  card no more than once.
- Simulation: cards with different compact and large heights, sweeping the
  scroll 1 px at a time down and up; every index is featured in order both
  ways. At each switch the bottom edge of the lower of the two cards (the newly
  featured one going down, the closing one going up) moves no more than the
  difference of the two cards' extra `(large - compact)` heights.
- Source/API guard: no React import, no `scrollTop`, and extra drawn-position
  fields passed to `pickFeatured` do not change its choice.

`apps/app/src/components/featured-card.dom.test.tsx`: the real page with stubbed
sizes: scrolling down and up, the end of full, filtered and searched lists,
server HTML, same link and image nodes, keyboard focus, and the short list.

`apps/app/src/hooks/use-featured-card.dom.test.tsx`: a page that grows after it
fitted, a switch that makes the page longer, another list while scrolled, a list
left and restored, a hold let go at both ends and on a short page, extra room on
touchscreens only, the page height kept at a switch and dropped for another list
or width, no pointing on a page that scrolls 90 px, and pointing that goes on
after a taller card made a fitting page scroll. The first card reporting 200 px
between offsets 310 and 311. A list with other cards, measured in both orders; a
list that shares cards, with a size only for the new one; sizes that reach the
handlers of the list before; cards that get another width; a wider window
without any new size; Tab and a press with `matches` throwing. Since issue
#284: the page keeps the height it settles at while cards are moving, and a
card's size counts again only once it is still.

`featured-card.dom.test.tsx`, "the movement from one featured card to the
next": a switch by scrolling asks the closing and the opening card to move on
one clock and no other card; a switch during a movement starts from what is
drawn; a size reported halfway does not change the choice; reduced motion,
the keyboard and another list ask for no movement. A page a fraction of a
pixel wide goes on taking turns; the size a card settles at is the whole-px
one the browser reports (the border of the third card is at 377 px, not
377.4); another width during a movement asks for no movement and the list
goes on taking turns; the keyboard focusing the card that is opening ends
every movement before the page brings it into view; two switches before one
drawing close the card on the screen and leave the one between alone; a late
end stops nothing; a moving card that leaves the list leaves no blank room;
the summary of a closing
card is hidden from assistive technology, and the link and the image of the
card are the same nodes.

`apps/app/e2e/places-scroll.spec.ts`: the real export in Chromium at 390 x 844:
the first card before any scroll; wheel, finger, Tab, reduced motion and filtered
lists, checked after every turn and frame by frame: one switch per card, no lost
wheel travel, no scroll offset written by the code, and at most 20 px of movement
outside the two cards (25 px in the widest column). Home, a smooth scroll and a strong flick from the end
reach 0. Pages that scroll only 5, 10 and 20 px (beach, 1280 px wide) and 10 px
(the whole list, 390 px wide), by wheel turns of 1 and 100 px: each card in order
down and up, the last one stays open at the end, the offset never jumps back and
the page never gets shorter. Two restaurants at 390 x 1300 by finger and by mouse. Pointing on a page
that scrolls one px. The whole list at 1280 x 800, after a resize from 800 to 1400 px
and after a phone is turned from 430 x 932 to 932 x 430. A kind picked and
dropped on a scrolled page, without a further scroll. The wheel with the mouse resting over the cards, on pages
that scroll 90 and 250 px, keeps the list order down and up. It prints the
movement at each switch. Since issue #284 it also takes one switch down and
one up frame by frame (several sizes between the two layouts, each step one
way, the search field and the panel within 20 px in every frame, the summary
fading), a fast flick that ends with one large card and none half open, the
change in one step with reduced motion, and it prints the frame times of one
switch with the CPU four times slower. A page 411.43 px wide (its root is
forced to that width) takes all its turns down and up. With the movements
ten times slower: Tab onto a card that is still opening ends its movement
before the page brings it into view, another width during a movement asks
the browser for no movement again, and the summary of a closing card is not
in the name of its link.

Existing gates: `./scripts/check.sh` and the app E2E/a11y steps that apply.

## Risks and the riskiest step

- **Riskiest:** keeping the reader's position stable while card heights change
  without writing `scrollTop` and without the browser anchoring moving the page
  again, and making the hysteresis robust to 1 px scroll jitter, filtered lists
  and very short pages. The simulation and jitter tests pin the properties.
- A switch to a card with less extra height would shorten the page. On a page
  that scrolls only a little the browser then moves the visitor back to the top
  and the first card opens again. The kept page height prevents it.
- The drawn page's range still grows when a card opens that is taller than all
  before it, and the borders near the end follow the range. Passed as it is, it
  could undo a switch while nobody scrolls. The wiring must pass a range that is
  the same whichever card is large, and test a short page for it.
- Measuring the first card's compact height before it has ever closed is
  unknown; the largest known height stands in for it and stays, also when the
  real one turns out taller or lower.
- The last card must still be featured when the page barely scrolls; the
  border step cap handles that.
- Overlap with open PRs #264, #262 and #263 on the same page; keep the
  `places/index.tsx` diff small and avoid their files.
- Static export/hydration: the first card must stay featured and all links must
  remain in raw HTML.

## Rejected options

- Writing `scrollTop` to compensate for the height change: stops finger
  momentum on iOS.
- Holding the opened card's name still, by drawing the content shifted and
  writing the offset later: it needed a reserve above the page and rules of its
  own for each switch, cut scrolls short, and at last opened the list with the
  wrong card large. Tried in three rounds after 87e2cf7c and taken out.
- A snapshot of the borders for each list and window width, with flags for what
  was already reported: sizes that are never reported again left the choice
  waiting for ever. Heights by place id need neither.
- Deciding the featured card from its currently drawn top/bottom position: a
  switch changes drawn positions and could trigger another switch.
- Leaving browser scroll anchoring on: it would move the page a second time.
- Treating a page that scrolls less than the cards' height difference as one that
  does not scroll: one more special rule, and the page would still jump.
- Letting the mouse point on every page shorter than `leastRange`: cards that
  the wheel moved under a resting mouse opened out of order.
- Animating card size: left out at first, as unnecessary and as it would need
  a reduced-motion branch. The owner then asked for the change to move
  (issue #284), so on the web the two cards now move over about 280 ms.
  Requirement 5 and position guarantee 7 of the spec say how that keeps the
  page around them still and the choice on settled sizes.
- Scrolling the last card up to the reading position: fights the visitor's
  scroll; borders capped to the page end make it reachable instead.
- Adding a dependency or using a virtualization library: static HTML must keep
  every place link (existing list is deliberately a plain ScrollView).
- Adding new visible text: not needed; any text would require six locales.
