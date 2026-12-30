# Pull request text: feature each place in turn as visitors scroll

## Summary

In the places list, the place the visitor scrolls to is now the large card, one at a time, down and up; before, only the first place was ever large. A small pure function picks the card from the scroll offset and the compact positions, and a hook feeds it. At a switch the two neighbouring cards trade their room in place and the rest of the page keeps still. The page never gets shorter at a switch: plain room at its end makes up for a smaller card. **The name and photo inside those two cards do move**, see "How far things move at a switch". The code never writes the scroll offset while the visitor scrolls. Refs #259, see "What is left".

## Phase-task

feature-on-scroll (issue #259).

## Done when, point by point

Proof is in `apps/app/e2e/places-scroll.spec.ts` (Chromium on the real export, 390 x 844) unless another file is named.

| Point | State | Proof |
| --- | --- | --- |
| One place at a time uses the existing featured layout, with the same photo and details | met | Exactly one large card after every wheel turn and in every frame. It is the same `PlaceCard` with `large`; pictures 1 to 3 show it on three places. |
| Every result can become featured, also the last and in a filtered list, with no tap | met | All 10 places, `?kind=beach` (3) and `?kind=restaurant` (2) reach their last card, also when the address is opened directly. A kind picked on a scrolled page gets the right card without another scroll. The two restaurants also at 390 x 1300 by finger: a list that fits a touchscreen gets plain room after the page. |
| The list keeps its order; no shifted position, flicker or stopped scroll | met, as the design decision of 30 December reads it | 9 switches each way for 10 places, in list order, none extra. The order also holds with the mouse resting over the cards on pages that scroll only 90 px (beach) and 250 px (all). On pages that scroll only 5, 10 or 20 px (beach, 1280 px wide) or 10 px (all, 390 px wide) each card opens in order and the last one stays open. The page never gets shorter. No wheel travel lost and no scroll offset written by the code. Nothing outside the two cards moves more than 16 px at 390 px wide, and 24 px in the widest column. The name and photo inside them do move. |
| Works in both directions on touchscreens and desktop; a tap still opens the page | met in Chromium | Wheel and emulated finger, down and up; the whole list by wheel also at 1280 x 800, after a resize from 800 to 1400 px, and after turning 430 x 932 to 932 x 430. One Home press, one smooth scroll and one strong flick from the end each reach 0 with the first card large. A tap on a compact card opens its page. Not tried on a real phone. |
| Keyboard reaches the same details; reduced motion respected; focus stable | met | Tab features each card, on its link and its favorite button, and the focus stays on that control. Browsers without `:focus-visible` go by the last key or press (hook test only; no such browser was run). Same order with `reducedMotion: "reduce"`; sizes are not animated. |

## How far things move at a switch

One slow scroll, 8 px a turn, beyond the wheel's own step:

| | Down, median / worst | Up, median / worst |
| --- | --- | --- |
| Switches (ideal 9) | 9 | 9 |
| Everything outside the two cards | 16 / 16 px | 16 / 16 px |
| Opened card, name | 48 / 52.5 px | 255.5 / 260 px |
| Closed card, name | 255.5 / 260 px | 48 / 52.5 px |
| Opened card, top edge | 308 / 308 px | 0 / 0 px |
| Opened card, bottom edge | 16 / 16 px | 308 / 308 px |

**The name and the photo inside the two cards move at a switch.** Going down, the card that opens grows upward: its photo appears above its name and the name moves up by about 50 px, while the name of the closing card moves up by about 256 px as its photo folds away. Going up it is the reverse: the opening card keeps its top edge and grows downward, so its name moves down by about 256 px, and the closing card's name moves down by about 50 px. That is the exchange itself. The 16 px outside is the difference between the two cards' extra heights.

## What is left

**The owner's look at the movement.** That the name and photo inside the two cards may move was decided by the agent that prepared the goal, not by the owner. The preview shows it.

**No real phone and no Safari.** Finger and flick were emulated in Chromium only.

**Empty room at the end of the page.** While a card is open that is smaller than one before it, up to 16 px at 390 px wide and 24 px at 1280 px. Short lists on touchscreens get more: at 390 x 1300 the two restaurants get 146 px of it, so that the page scrolls 72 px. At 844 and 1100 px tall they get none.

**Big steps on a short page.** With a mouse, a page that scrolls only a little gives each card only a few px, so one large jump can pass over a card: the three beaches at 390 x 1300 scroll 18 px, where pointing does not open a card. Turns of 1 or 2 px open all three, down and up; turns of 100 px go from the first to the last and back. On the whole list with a 250 px range, 16 px a turn passed over three cards on the way up; 8 px did not. On a page that scrolls 5 to 20 px, only the finest turns, as a touchpad sends them, stop at each card.

Refs #259

## Commands run

The red runs, each on the code named:

- `pnpm exec vitest run --project app apps/app/src/lib/featured-card.test.ts` at b1f74261 (red) — "Tests  9 failed | 4 passed (13)"
- `pnpm exec vitest run --project app apps/app/src/components/featured-card.dom.test.tsx apps/app/src/hooks/use-featured-card.dom.test.tsx` at e30bb13e (red) — "Tests  7 failed | 4 passed (11)"
- `pnpm e2e places-scroll -g "resting mouse|one-pixel"`, the new tests with the hook of da9cf59d (red) — "2 failed", "1 passed (12.2s)"

- `pnpm e2e places-scroll -g "scrolls only"`, the new tests on an export of 35dfc14a (red) — "4 failed"

- the three test files of the feature with the hook of d35bfeea (red) — "Tests  9 failed | 39 passed (48)"; the test of the first card that turns out taller, with the hook of e603462f (red) — "Tests  1 failed | 47 skipped (48)"
- `pnpm e2e places-scroll --workers=3 --fully-parallel -g "wide and turned|a kind picked|one kind|scrolls only|short list"` on an export with the hook of d35bfeea (red) — "7 failed", "4 passed (24.4s)"

The next three ran on the final code: d35bfeea plus the edits of the commit that holds this text. `runs.txt` lists the file hashes.

- `pnpm exec vitest run --project app` with `featured-card.test.ts`, `featured-card.dom.test.tsx` and `use-featured-card.dom.test.tsx` (green) — "Tests  48 passed (48)"
- `pnpm e2e places-scroll journeys no-js --workers=3 --fully-parallel`, after a fresh export — "37 passed (1.2m)", 22 of them in `places-scroll`
- `./scripts/check.sh` — "check: OK"
- `pnpm visual` — not run: Docker is not available on the machine used

## Artifacts

- kind: report — [`runs.txt`](https://github.com/luandro/guia-la/blob/feature-on-scroll/docs/evidence/2026-12/feature-on-scroll/runs.txt)
- kind: screenshot — [`1-top.png`](https://github.com/luandro/guia-la/blob/feature-on-scroll/docs/evidence/2026-12/feature-on-scroll/1-top.png), [`2-middle.png`](https://github.com/luandro/guia-la/blob/feature-on-scroll/docs/evidence/2026-12/feature-on-scroll/2-middle.png), [`3-end.png`](https://github.com/luandro/guia-la/blob/feature-on-scroll/docs/evidence/2026-12/feature-on-scroll/3-end.png), [`4-filtered.png`](https://github.com/luandro/guia-la/blob/feature-on-scroll/docs/evidence/2026-12/feature-on-scroll/4-filtered.png) (pt-BR, 390 x 844). The fixtures have no photos, so the cards show the drawing of their kind.

Test report: <link to the `test-report-<sha>` artifact of this PR's CI run>

## Risks

- The visual compare must still run in CI. No baseline was changed and none should: with the gate's own `growViewportToContent`, `/en/places` keeps its first card large. No pixels were compared for `pages/en-places-list.png`.
- Not every test has a red run. Before the last correction only three in `use-featured-card.dom.test.tsx` were seen to fail (the two added with the kept page height were not): choice dropped and touchscreen room against the hook of 87e2cf7c, and the card passing under the mouse against that of da9cf59d; the rest were committed together with the hook (b09229d1) or the review fixes (d4fb283a). The nine that failed for the last correction are listed in `runs.txt`. `places-scroll.spec.ts` was added after the feature; its two resting-mouse tests, its four tests of pages that scroll only a little and its four newest ones (wide, resized and turned windows, a kind picked while scrolled) were seen to fail.
- Tests changed: in `featured-card.test.ts` the two tests of an unknown compact height that 0fb0df1a removed are back. Their cases are unchanged; the title of the second one now says that the learned height is not the largest, because the corrected spec allows a taller one. The test that had replaced them compared an array with itself and is now a test through the hook. In `use-featured-card.dom.test.tsx` "chooses again for another list" expects the right card at once again, as before 0fb0df1a, and the disjoint list now expects a card other than the first.
- The first card's estimate stays until the list or the card width changes. In the fixtures it is 16 px too tall, so later cards open 16 px of scroll later than with its real height.
- Only Chromium was used: no Safari, no real phone.
- #264, #262 and #263 touch the same page.

## Docs updated

- `docs/features/feature-on-scroll/{intent.md,spec.md,plan.md,pr-notes.md}`
- `docs/evidence/2026-12/feature-on-scroll/runs.txt` and the four pictures beside it

## Next unblocked

none

## Review tier

- [ ] Non-hard (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT` merge; governance files need owner approval, or merge under D-24 when every AGENTS.md condition holds and its stop list is untouched
- [x] Hard PR: full cycle
