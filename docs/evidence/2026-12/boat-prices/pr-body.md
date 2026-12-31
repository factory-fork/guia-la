## Summary

A boat route page could keep an unpriced saved timetable after a server error or slow answer, even while the phone was online, because the saved answer looked like a live one. The offline worker now marks sanitized saved route answers with a header that the typed client and route reader pass through, and the page plans bounded background reads for saved routes. Waits grow (15s, 30s, 60s, 120s), pause when the page is hidden, left or offline without losing the budget, and stop after four tries until a reconnect or a new visit. Live fareless routes stay separate and price expiry checks are preserved. No new visitor text, dependency or screenshot.

Closes #274

## Phase-task

Boat fares: saved route identification and open-route price recovery (#274).

## Commands run

Quoted from [`docs/evidence/2026-12/boat-prices/runs.txt`](https://github.com/luandro/guia-la/blob/87a987b40b4c10adb80de8368aa27f42805c803a/docs/evidence/2026-12/boat-prices/runs.txt), made on 2026-12-31 with Node v24.22.2, pnpm 12.10.1, vitest 5.1.1 and Playwright 1.65.1.

- `node_modules/.bin/vitest run apps/app/src/hooks/boat-recovery.dom.test.tsx` on the tree of `9ed5c049` (red: the corrected test, before the fix; exit code 1) — "Tests  2 failed (2)"; both cases at the last assertion of the test, line 202: `AssertionError: expected '{"data_available":true,"timezone":"Am…' to contain '"weekday":222'`
- `node_modules/.bin/vitest run apps/app/src/hooks/boat-recovery.dom.test.tsx` at `776a2004` (green: the same test file after the fix; exit code 0) — "Tests  2 passed (2)"
- `pnpm e2e boat-prices-offline.spec.ts --project=chromium-offline` at `776a2004`, on a fresh export of that head (exit code 0) — "2 passed (1.0m)": "an online 503 at expiry replays the saved timetable, then shows the new price without navigation or reconnect (29.0s)" and "an online stall at expiry replays the saved timetable, then shows the new price without navigation or reconnect (29.2s)"

`9ed5c049` adds the test and nothing else; the recovery hook first appears in the next commit, `e93f9a8f`, and the test file is unchanged from `9ed5c049` on. The commits after `776a2004`, up to and including the one that adds this text, change only files under `docs/`.

## Artifacts

- kind: report — [`docs/evidence/2026-12/boat-prices/runs.txt`](https://github.com/luandro/guia-la/blob/87a987b40b4c10adb80de8368aa27f42805c803a/docs/evidence/2026-12/boat-prices/runs.txt): the corrected replay in full. Red on the tree of `9ed5c049`, green at `776a2004`, and the Chromium offline run at `776a2004` for the 503 and the stall.

QA proof: not attached yet. Visitors can see this change, so before merge it is tried at the published head (D-33, PR-EVIDENCE.md "QA proof"), on the web preview or on staging, and linked here from a pull request comment.

Test report: added by the pipeline.

## Risks

- After four failed retries (about 4 minutes) an open route stops until a reconnect event or a new visit; showing the page again does not restart it. Native has no reconnect event, so a longer outage needs the page reopened.
- Home and transport hosts have an older `useMoreBoats` loop that asks every 120 s when no departures are left, without a limit or visibility check. That predates this branch and is not the route page.
- Minor review notes: `docs/features/boat-fares/plan.md` still names `5d2850eb` instead of `9ed5c049`, and a comment in `use-boat-read.dom.test.tsx` is outdated.

## Docs updated

- `docs/features/boat-fares/intent.md`
- `docs/features/boat-fares/plan.md`
- `docs/features/boat-fares/spec.md`
- `docs/evidence/2026-12/boat-prices/runs.txt`
- `docs/evidence/2026-12/boat-prices/pr-body.md` (this text)

## Next unblocked

none

## Review tier

- [ ] Non-hard (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT` merge; governance files need owner approval, or merge under D-24 when every AGENTS.md condition holds and its stop list is untouched
- [x] Hard PR: full cycle
