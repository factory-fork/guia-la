# Quality budgets

Phase 05. Sections land with their own PRs: 05-8 records the native E2E
deferral below; 05-10 adds the fast-gate composition, the under-10-minute
time budget and trap-class coverage
([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)). The quarantine
rules are in [flaky-protocol.md](flaky-protocol.md).

## Fast gate composition

The required check is the `Fast gate` job in
[ci.yml](../../.github/workflows/ci.yml). It fails unless every job in its
`needs` succeeded, so a skipped or cancelled job cannot pass:

| Job (id) | What it gates |
| --- | --- |
| `secrets` | trufflehog secret scan |
| `docs` | `./scripts/check.sh`, generated HTML committed |
| `workspace` | hook regression tests; format, lint, typecheck, i18n, brand colours, quarantine expiry, tests; S1 export plus bundle scan; Expo pins; dependency audit |
| `codeql` | CodeQL for `actions` and `javascript-typescript` (two matrix legs) |

The a11y and visual jobs are not in `needs` and are not required. The table
is kept by hand. `tools/quality-budgets/stats.test.ts` only fails if the job
ids and names in `stats.mjs` drift from the workflow; update this table with
any change to `needs`.

## Time budget

Target: the Fast gate finishes in under 10 minutes
([review.md:90-101](../../planning/review.md#L90)). A run over the target is a
defect in the gate, not a reason to drop a job.

Measured 2026-12-02 on the last 20 `ci.yml` runs (5 on main, 15 on pull
requests; none excluded), wall clock from the first fast job start to the Fast
gate end, on the free `ubuntu-latest` runner at $0:

| Sample | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| all | 20 | 88 s | 96 s | 97 s |
| push to main | 5 | 83 s | 90 s | 90 s |
| pull request | 15 | 88 s | 97 s | 97 s |

p95 is about 1.6 minutes, well inside the 10-minute target. Percentiles use
nearest rank. Reproduce with `pnpm ci:fast-gate-stats 20` (needs `gh` auth);
the maths and job selection live in
[tools/quality-budgets/stats.mjs](../../tools/quality-budgets/stats.mjs). Runs
whose gate was cancelled or unfinished are excluded and counted, never read as
zero. Re-measure when a job is added to the gate.

## Trap-class coverage

Coverage is stated per failure class, not as a percentage
([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)). The
authoritative list is [traps.md](traps.md); this is the summary.

| Failure class | Trap | Status |
| --- | --- | --- |
| Async view with no deadline, empty, error or retry state | `legacy-60-spinner` | active |
| Wrong tide day after 21:00 local | `legacy-62-tide-rollover` | pending, Phase 08 |
| Boat ignores weekday mask or validity window | `legacy-64-boat-validity` | pending, Phase 08 |
| `navigator.onLine` gates navigation | `legacy-66-offline-nav` | active |
| Locale catalog missing a rendered key | `d14-missing-translation-key` | active |
| Hardcoded user-facing string | `d14-hardcoded-string` | active (fixture; gate lands with 05-7) |

Two of six classes are pending and are `it.todo` plus an absence guard, not
skips ([flaky-protocol.md](flaky-protocol.md#what-counts-as-a-skip)).

## Native E2E

native E2E prototype measured on Android — S13 2/20 failed before the launch fix, 0/20 after (owner threshold: at most 1 in 20); not a gate

Task 8's prototype ran under the owner's route B approval
([PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)).
`.maestro/smoke.yaml` checks three things: the app opens, the destination
renders, and a place detail opens. `.github/workflows/native-e2e.yml` builds
the app on the runner, at $0 with no secrets, and runs the flow on an Android
emulator. It runs only on a manual dispatch and the weekly schedule, never per
pull request, and it is not a required check.

The phase acceptance item stays unchecked
([phase-05.md:209](../../planning/src/phases/phase-05.md#L209)). This is a
measured prototype, not a pass. Three items are still open:

- **The flake rate is measured against an owner threshold.** Before the launch fix, 18 of
  20 iterations passed. Both failures were flakes at the first checkpoint, and
  the one with logs was a Maestro launch race, not an app defect. After the
  fix, which clears app state before Maestro launches the app, 20 of 20
  passed. That is a small sample
  ([simulators.md](../pipeline/simulators.md#phase-05-outcome-prototype-measured-decision-pending),
  [evidence](../evidence/2026-12/p05-8-emulator-proto/README.md)). The owner set
  the threshold on 2026-12-18 (Owner approvals below).
- **iOS is not measured.** The approval covers the Android emulator only.
- **The free plan still has no Maestro jobs.** EAS Workflows on Free gives 60
  CI/CD minutes and no Maestro jobs ([budget.md:25](../pipeline/budget.md#L25)).
  Route B does not use them.

## Activation routes

- **A. EAS build.** Not taken. The owner chose route B.
- **B. $0 prototype on a runner build.** Taken on 2026-12-17 and measured on
  2026-12-18 (above). A workflow run costs 15 to 21 runner minutes, which is
  free while the repository is public.

## Owner approvals

- The real-device smoke list for RC is approved (PR #52, 2026-12-17).
- Route B is approved (PR #52, 2026-12-17).
- **S13 threshold (owner, 2026-12-18, [PR #129](https://github.com/luandro/guia-la/pull/129#issuecomment-7837070136)):** "the weekly Android emulator smoke (S13) may fail at most 1 in 20 runs (5%) after the launch-race fix; above that, use the quarantine protocol". After the fix 0 of 20
  failed, within it. Making the run a required or per-PR check would need a separate owner decision.

## Activation trigger

Each weekly run is compared with the owner's S13 threshold above; above it,
the quarantine protocol applies. The run stays evidence only, not a gate. The status line stays as it is, and the checklist item stays
unchecked. Silence or the passage of time never turns it into a pass.
