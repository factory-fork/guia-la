# Pull request text: feature each place in turn as visitors scroll

## Summary

In the places list, the place the visitor scrolls to is now the large card, one at a time, down and up; before, only the first place was ever large. A small pure function picks the card from the scroll offset and the compact positions, and a hook feeds it. On web, the name of the card that opens is held in place; native apps do not hold names. The page writes the scroll offset only once it is still. Refs #259: what was not tried on a real phone is under "What is left".

## Phase-task

feature-on-scroll (issue #259).

## Done when, point by point

Proof is in `apps/app/e2e/places-scroll.spec.ts` (Chromium on the real export, 390 x 844) unless another file is named.

| Point | State | Proof |
| --- | --- | --- |
| One place at a time uses the existing featured layout, with the same photo and details | met | Exactly one large card after every wheel turn and in every frame. It is the same `PlaceCard` with `large`; pictures 1 to 3 show it on three places. |
| Every result can become featured, also the last and in a filtered list, with no tap | met | All 10 places, `?kind=beach` (3) and `?kind=restaurant` (2) reach their last card. The two restaurants also at 390 x 1300 by finger, down and up: a list that fits gets extra room on touch devices. |
| The list keeps its order; no shifted position, flicker or stopped scroll | not established | Earlier runs are superseded; corrected-revision browser counts are not yet available. |
| Works in both directions on touchscreens and desktop; a tap still opens the page | met in Chromium | Wheel and emulated finger, down and up; a tap on a compact card opens its page. Not tried on a real phone. |
| Keyboard reaches the same details; reduced motion respected; focus stable | met | Tab features each card, on its link and its favorite button, and the focus stays on that control. Same order with `reducedMotion: "reduce"`; sizes are not animated. |

## How far things move at a switch

One slow scroll, 8 px a turn, beyond the wheel's own step:

| | Down, median / worst | Up, median / worst |
| --- | --- | --- |
| Switches (ideal 9) | 9 | 9 |
| Opened card, name | 0 / 0 px | 0 / 0 px |
| Opened card, bottom edge | 32 / 52.5 px | 52.5 / 52.5 px |
| Opened card, top edge | 260 / 260 px | 255.5 / 260 px |

The name is held still, so the card grows around it: the picture opens above and the summary below. Before the final review the name moved by up to 52.5 px down and 260 px up. The hold is a `translateY` on the content; it goes into the scroll offset once the page is still for 150 ms.

## What is left

**No real phone and no Safari.** Momentum was tested with an emulated flick in Chromium only. The design avoids the offset writes that stop momentum on iOS, but nobody has tried it there.

**A long way up can stop once before the top.** While a name is held, the browser's own offset can run out first. The scroll ends there, the hold is folded in, and the visitor scrolls on. In the slow run this cut 2 of the wheel turns short on the way up, none down.

**Extra room under short lists on touch devices.** It shows as empty space at the end of the page. Desktop pages that fit are unchanged, and a mouse still points at a card.

Refs #259

## Commands run

- `pnpm exec vitest run --project app apps/app/src/lib/featured-card.test.ts` at b1f74261 (red) — "Tests  9 failed | 4 passed (13)"
- `pnpm exec vitest run --project app apps/app/src/components/featured-card.dom.test.tsx apps/app/src/hooks/use-featured-card.dom.test.tsx` at e30bb13e (red) — "Tests  7 failed | 4 passed (11)"
- the same three files at b09229d1 (green) — "Tests  27 passed (27)"; at d4fb283a — "Tests  32 passed (32)"
- `pnpm e2e places-scroll journeys no-js` at d4fb283a, after a fresh export — "21 passed (1.1m)"
- `./scripts/check.sh` — "check: OK"
- `pnpm visual` — not run: Docker is not available on the machine used

- `pnpm exec vitest run --project app apps/app/src/hooks/use-featured-card.dom.test.tsx apps/app/src/lib/featured-card.test.ts` — 28 tests passed. Corrected-revision export/E2E and `./scripts/check.sh` have not been run.

## Artifacts

- kind: report — `docs/evidence/2026-12/feature-on-scroll/runs.txt`
- kind: screenshot — `1-top.png`, `2-middle.png`, `3-end.png`, `4-filtered.png` (pt-BR, 390 x 844). The fixtures have no photos, so the cards show the drawing of their kind.

Test report: <link to the `test-report-<sha>` artifact of this PR's CI run>

## Risks

- The visual compare must still run in CI. No baseline was changed and none should: with the gate's own `growViewportToContent`, `/en/places` keeps its first card large. No pixels were compared for `pages/en-places-list.png`.
- The tests of the final review fixes were written with the fixes. The list-restored test was seen to fail with that one fix taken out.
- The pictures were taken before the final review fixes: the order and layout are the same, the scroll positions are not.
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
