# Plan: feature each place in turn as visitors scroll through the places list

## Files that change

- `docs/features/feature-on-scroll/{intent.md,spec.md,plan.md}` — these notes.
- `apps/app/src/lib/featured-card.ts` — new pure module (`compactTops`,
  `pickFeatured`); type-checking stubs land with the red tests, the behaviour
  lands in the next commit.
- `apps/app/src/lib/featured-card.test.ts` — new unit and simulation tests.
- `apps/app/src/hooks/use-featured-card.ts` — new hook: measures the page,
  calls `pickFeatured`, and returns the featured index with the props for the
  ScrollView, the list View and each card. Its tests are beside it.
- `apps/app/src/components/place-card.tsx` — passes `onLayout`, `onFocus` and
  `onPointerEnter` to its outer View, and draws the picture in one place of the
  tree, so a switch keeps the same link and image.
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
   and never write `scrollTop` while the page moves. Do not pass the drawn
   page's range as it is: it changes at every switch (see Risks).
4. Evidence: from the real page at phone size 390 x 844, pt-BR, capture
   `1-top.png`, `2-middle.png`, `3-end.png`, `4-filtered.png`; measure in the
   browser over a slow scroll down and up how far the featured card jumps on
   screen and how often the featured card changes; report the numbers in the
   PR. Name any visual baseline that would change; do not update baselines.
5. Run `./scripts/check.sh` and relevant `pnpm check:ci` steps; quote verbatim
   outputs in the PR evidence.

## Position guarantee (what we do and do not claim)

- The name of the card that opens stays where it is on the screen, down and up.
  A switch closes one card and opens its neighbour, which would move that name
  by up to 52 px going down and by the picture's 260 px going up. The hook
  reads where the name is before the switch and, in the commit that draws it,
  shifts the content by the difference with `translateY`.
- The shift is not a `scrollTop` write: that stops a finger's momentum on iOS.
  Once no scroll event came for 150 ms and no finger is on the list, the shift
  is folded into `scrollTop`, and nothing moves on the screen.
- Web uses logical coordinates (`native offset - shift - reserve`) for
  selection, measurement and focus. The reserve is excluded from list tops
  and ranges, recalculated for each list, and cannot be exposed above the
  visible top. The shift is not settled mid-ascent.
- A name is held only as far as the page scrolls. At the very top the page
  itself stays in place, not the first card's name.
- Phone apps do not hold the name: it needs browser calls.
- `overflow-anchor: none` on the scrolling list turns off the browser's own
  scroll anchoring so it cannot move the page a second time.
- Holding a name moves the scroll position, so the borders alone could undo a
  switch. `stepFeatured` therefore also keeps every card for a stretch of
  scroll (64 px, less where the page is short) in either direction, and opens a
  card above only where the page has room below to hold its name.
- No size animation, so reduced motion needs no special case.

## How the hook measures and chooses

- **Range:** the smallest `content - viewport` seen since the ids, the width or
  the viewport height changed, and since the page was last at its top. The last
  part is needed because the page also grows by itself: the offline panel under
  the list appears after the first measurement. Without it a short list that
  fitted for a moment kept a range of 0 and never left its first card. At the
  top the first card is featured whatever the range is, so starting over there
  cannot flip a card.
- **Room:** a list too short to give every card its turn gets extra space after
  the page (`neededRange`), once it is measured. A list that fits the screen
  gets it only where there is touch, because a mouse can point at its cards.
- **Another list** (search, kind, saved) starts at its first card, then chooses
  again from the current offset. The old choice is dropped, so going back to a
  list does not revive it.
- **Keyboard:** focus with `:focus-visible` on a card's link or favorite button
  features that card and holds it until the visitor scrolls 96 px away from
  where the focus left the page, or a quarter of the scroll range if that is
  less, or reaches the top or the end. One frame after the focus the card is brought
  fully into view with `scrollIntoView({ block: "nearest" })`. This is the only
  place where the page moves itself. Focus from a press is ignored.
- **Mouse:** pointing at a card features it only while the page cannot scroll.
  A card opened that way may make the page scroll a little; pointing then still
  works until a scroll releases it.
- Phones skip the keyboard part: it needs browser calls.

## Tests that prove it

`apps/app/src/lib/featured-card.test.ts`:

- `compactTops`: stacking, unknown compact height counting as the largest
  known one, and learning the real height only lowering later tops/borders and
  never flipping the choice back.
- `pickFeatured`: first card at top and overscroll, last card at page end, one
  card, a list that cannot scroll (gives 0), a page that scrolls only 40 px
  reaching every index, a filtered list (including one remaining card),
  clamping a `current` from outside the list, scrolling down then up with
  hysteresis, and a few pixels of jitter at every border changing the featured
  card no more than once.
- Simulation: cards with different compact and large heights, sweeping the
  scroll 1 px at a time down and up; every index is featured in order both
  ways. At each switch the bottom edge of the lower of the two cards (the newly
  featured one going down, the closing one going up) moves no more than the
  difference of the two cards' extra `(large - compact)` heights.
- Source/API guard: no React import, no `scrollTop`, and extra drawn-position
  fields passed to `pickFeatured` do not change its choice.

- `stepFeatured`: every card in order both ways while names are held, on the
  shortest page `neededRange` allows and on a longer one, with room for every
  hold; no switch back within 30 px; a jump to either end.

`apps/app/src/components/featured-card.dom.test.tsx`: the real page with stubbed
sizes: scrolling down and up, the end of full, filtered and searched lists,
server HTML, same link and image nodes, keyboard focus, and the short list.

`apps/app/src/hooks/use-featured-card.dom.test.tsx`: a page that grows after it
fitted, a switch that makes the page longer, another list while scrolled, a list
left and restored, and extra room on touchscreens only.

`apps/app/e2e/places-scroll.spec.ts`: the real export in Chromium at 390 x 844:
wheel, finger, Tab, reduced motion and filtered lists, checked after every
turn and frame by frame: the opened name moves by the scroll alone. Two
restaurants at 390 x 1300 by finger, and a flick that goes on past a switch
with no `scrollTop` write while the page moves. It prints the movement.

Existing gates: `./scripts/check.sh` and the app E2E/a11y steps that apply.

## Risks and the riskiest step

- **Riskiest:** keeping the reader's position stable while card heights change
  without writing `scrollTop` and without the browser anchoring moving the page
  again, and making the hysteresis robust to 1 px scroll jitter, filtered lists
  and very short pages. The simulation and jitter tests pin the properties.
- The drawn page's range changes at every switch, and the borders near the end
  follow it. Passed as it is, it makes the choice flip back and forth on a
  short page while nobody scrolls. The wiring must pass a range that is the
  same whichever card is large, and test a short page for it.
- Measuring the first card's compact height before it has ever closed is
  unknown; using the largest known height keeps later borders monotonic.
- The last card must still be featured when the page barely scrolls; the
  border step cap handles that.
- Overlap with open PRs #264, #262 and #263 on the same page; keep the
  `places/index.tsx` diff small and avoid their files.
- Static export/hydration: the first card must stay featured and all links must
  remain in raw HTML.

## Rejected options

- Writing `scrollTop` at the switch to compensate for the height change: stops
  finger momentum on iOS. It is written only once the page is still.
- Deciding the featured card from its currently drawn top/bottom position: a
  switch changes drawn positions and could trigger another switch.
- Leaving browser scroll anchoring on: it would move the page a second time.
- Animating card size: unnecessary and would need a reduced-motion branch.
- Scrolling the last card up to the reading position: fights the visitor's
  scroll; borders capped to the page end make it reachable instead.
- Adding a dependency or using a virtualization library: static HTML must keep
  every place link (existing list is deliberately a plain ScrollView).
- Adding new visible text: not needed; any text would require six locales.
