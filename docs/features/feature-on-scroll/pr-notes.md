# Pull request text: feature each place in turn as visitors scroll

## Summary

In the places list, the place the visitor scrolls to is now the large card, one at a time, down and up; before, only the first place was ever large. A small pure function picks the card from the scroll offset and the compact positions, and a hook feeds it. The page never writes the scroll offset while the visitor scrolls. Refs #259: two points are left open, see "What is left".

## Phase-task

feature-on-scroll (issue #259).

## Done when, point by point

Proof is in `apps/app/e2e/places-scroll.spec.ts` (Chromium on the real export, 390 x 844) unless another file is named.

| Point | State | Proof |
| --- | --- | --- |
| One place at a time uses the existing featured layout, with the same photo and details | met | Exactly one large card after every wheel turn and in every frame. It is the same `PlaceCard` with `large`; pictures 1 to 3 show it on three places. |
| Every result can become featured, also the last and in a filtered list, with no tap | **met only where the page scrolls** | All 10 places, `?kind=beach` (3) and `?kind=restaurant` (2) reach their last card. Not met for a short list on a tall touch screen, see "What is left". |
| The list keeps its order; no shifted position, flicker or stopped scroll | **order, flicker and scroll met; position held only in part** | Cards are featured in list order; 9 switches each way for 10 places, none extra; the offset only moves by the wheel's own step. What is below the switch stays within 16 px, but going up the opened card's own name jumps about 256 px, see below. |
| Works in both directions on touchscreens and desktop; a tap still opens the page | met in Chromium | Wheel and emulated finger, down and up; a tap on a compact card opens its page. Not tried on a real phone, and a flick with momentum was not tested. |
| Keyboard reaches the same details; reduced motion respected; focus stable | met | Tab features each card, on its link and its favorite button, and the focus stays on that control. Same order with `reducedMotion: "reduce"`; sizes are not animated. |

## How far things move at a switch

One slow scroll, 8 px a turn, beyond the wheel's own step:

| | Down, median / worst | Up, median / worst |
| --- | --- | --- |
| Switches (ideal 9) | 9 | 9 |
| Opened card, bottom edge | 16 / 16 px | 308 / 308 px |
| Opened card, top edge | 308 / 308 px | 0 / 0 px |
| Opened card, name | 48 / 52.5 px | 255.5 / 260 px |
| Lower of the two cards, bottom edge | 16 / 16 px | 16 / 16 px |

Going down the card opens upward, so its top edge jumps and what is below stays. Going up it opens downward from its own top edge, so **its bottom edge and name do jump**, while the closing card's bottom edge and all below it stay. The 16 px is the difference between the two cards' extra heights. Avoiding the rest would mean writing the scroll offset, which stops a finger's momentum on iOS (see `plan.md`).

## What is left

**Going up, the opened card's text jumps.** Its bottom edge moves 308 px, more than the 16 px difference between the two cards. The hook cannot fix this without writing the scroll offset, which the plan rules out. The owner should judge on a phone whether it is acceptable.

**A short list on a tall touch screen.** On a touch screen tall enough to show a whole short filtered list, nothing scrolls, so only the first card is large. Measured with the two restaurants: at 390 x 1300 the second card never opens by touch; at 844 and 1100 px tall it does. Mouse (pointing) and keyboard (Tab) still open the others. "Every result, no tap" stays open in this case. The owner has accepted neither point, so this says Refs, not Closes.

Refs #259

## Commands run

- `pnpm exec vitest run --project app apps/app/src/lib/featured-card.test.ts` at b1f74261 (red) — "Tests  9 failed | 4 passed (13)"
- `pnpm exec vitest run --project app apps/app/src/components/featured-card.dom.test.tsx apps/app/src/hooks/use-featured-card.dom.test.tsx` at e30bb13e (red) — "Tests  7 failed | 4 passed (11)"
- the same three files at b09229d1 (green) — "Tests  27 passed (27)"; at d4fb283a — "Tests  32 passed (32)"
- `pnpm e2e places-scroll journeys no-js` at d4fb283a, after a fresh export — "21 passed (1.1m)"
- `./scripts/check.sh` — "check: OK"
- `pnpm visual` — not run: Docker is not available on the machine used

## Artifacts

- kind: report — `docs/evidence/2026-12/feature-on-scroll/runs.txt`
- kind: screenshot — `1-top.png`, `2-middle.png`, `3-end.png`, `4-filtered.png` (pt-BR, 390 x 844). The fixtures have no photos, so the cards show the drawing of their kind.

Test report: <link to the `test-report-<sha>` artifact of this PR's CI run>

## Risks

- The visual compare must still run in CI. No baseline was changed and none should: with the gate's own `growViewportToContent`, `/en/places` keeps its first card large. No pixels were compared for `pages/en-places-list.png`.
- The first 3 tests in `use-featured-card.dom.test.tsx` were committed together with the hook (b09229d1), and the 5 tests added with the review fixes were committed together with those fixes (d4fb283a), so none of them has a red run. `places-scroll.spec.ts` was added after the feature and has none either.
- Only Chromium was used: no Safari, no real phone.
- #264, #262 and #263 touch the same page.

## Docs updated

- `docs/features/feature-on-scroll/{intent.md,spec.md,plan.md,pr-notes.md}`
- `docs/evidence/2026-12/feature-on-scroll/runs.txt`

## Next unblocked

none

## Review tier

- [ ] Non-hard (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT` merge; governance files need owner approval, or merge under D-24 when every AGENTS.md condition holds and its stop list is untouched
- [x] Hard PR: full cycle
