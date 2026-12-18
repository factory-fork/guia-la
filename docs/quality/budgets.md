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
| `workspace` | hook regression tests; format, lint, typecheck, i18n, brand colours, quarantine expiry, tests; S1 export plus bundle scan; credential-prompt check; D1 parity and Worker smoke on workerd (on a PR only when their path filter matches: D1 paths, the lockfile, the workspace file, `ci.yml`, `scheduled.yml`, or a `package.json` that pins a workerd runtime; always on push to main); Expo pins; dependency audit |
| `codeql` | CodeQL for `actions` and `javascript-typescript` (two matrix legs) |
| `gitleaks` | gitleaks secret scan: the PR range on pull requests, the full history on push |
| `dependency-review` | new dependencies with a high or critical advisory. Required on both events: it reports "not applicable" on pushes and on PRs with no manifest or lockfile change, and does not skip |
| `e2e` | Playwright journeys on the web export, and the test report |

The `needs` list is `[secrets, gitleaks, dependency-review, docs, workspace, codeql, e2e]`. The a11y and visual jobs are not in `needs` and are not required. The table
is kept by hand. `tools/quality-budgets/stats.test.ts` only fails if the job
ids and names in `stats.mjs` drift from the workflow; update this table with
any change to `needs`.

## Time budget

Target: the Fast gate finishes in under 10 minutes
([review.md:90-101](../../planning/review.md#L90)). A run over the target is a
defect in the gate, not a reason to drop a job.

Measured 2026-12-17 on the last 20 `ci.yml` runs (2 on main, 18 on pull
requests; none excluded), wall clock from the first fast job start to the Fast
gate end, on the free `ubuntu-latest` runner at $0:

| Sample | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| all | 20 | 161 s | 188 s | 197 s |
| push to main | 2 | 163 s | 177 s | 177 s |
| pull request | 18 | 159 s | 197 s | 197 s |

p95 is about 3.1 minutes, inside the 10-minute target. It was 96 s on
2026-12-02. Look for the cause if p95 stays above 5 minutes. Percentiles use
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
| Hardcoded user-facing string | `d14-hardcoded-string` | active |

Two of six classes are pending and are `it.todo` plus an absence guard, not
skips ([flaky-protocol.md](flaky-protocol.md#what-counts-as-a-skip)).

## Native E2E

native E2E pending — S13/budget/credentials

No `.maestro/` flow ships in Phase 05. Task 8 is explicitly deferred under the
phase note ([phase-05.md:81](../../planning/src/phases/phase-05.md#L81)), and
the acceptance checklist item stays unchecked
([phase-05.md:209](../../planning/src/phases/phase-05.md#L209)). This is a
blocked gate, not a pass.

The blocking reasons, each verifiable in the repo:

- **S12 has its first samples.** The first EAS builds ran on 2026-12-15
  ([simulators.md:36](../pipeline/simulators.md#L36)). This no longer blocks the
  flow; the two reasons below do.
- **S13 is unmeasured.** There is no Maestro flow to measure; one would be
  written here ([simulators.md:37](../pipeline/simulators.md#L37)).
- **The free plan has no Maestro jobs.** EAS Workflows on Free gives 60 CI/CD
  minutes and no Maestro jobs ([budget.md:25](../pipeline/budget.md#L25)),
  and Starter ($19/month) needs an owner decision under D-16.

## Activation routes

Either route lifts the deferral; the flow then lands as its own PR.

- **A. EAS build.** The binary source is available since 2026-12-15:
  `EXPO_TOKEN` and the project link exist, and builds run. The owner still
  chooses the route, and S13 is still unmeasured: one smoke flow, about 20
  runs on the emulator, using an EAS build's binary
  ([simulators.md:29,41](../pipeline/simulators.md#L29)). Maestro jobs hosted
  by EAS still need a paid plan.
- **B. $0 prototype on a runner build.** The owner authorises Option B with a
  build on the runner: `expo prebuild` plus Gradle on `ubuntu-latest`, no
  `EXPO_TOKEN` and no EAS build spent
  ([simulators.md:15,30](../pipeline/simulators.md#L30)). One flow runs
  about 20 times on the Android emulator to record S13
  ([simulators.md:41](../pipeline/simulators.md#L41)); this is the agent
  recommendation ([simulators.md:52](../pipeline/simulators.md#L52)).

## Owner approvals

Both approved 2026-12-17 in the [#52 comment](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989).

- The real-device smoke list for RC: approved, with additions; the list is in
  [flaky-protocol.md](flaky-protocol.md#real-device-smoke-list-for-rc).
- The prototype-or-defer route: the owner wrote "I authorize the $0 prototype,
  option B: build on the GitHub runner, Android emulator, one Maestro flow run
  20 times. It stays non-required on pull requests. No paid plan." The flow is
  not built yet; this section does not claim it is.

## Activation trigger

Re-check at the first of: the first EAS build, the Phase 06 kickoff, or
2027-01-05. The first EAS build triggered this on 2026-12-15: the deferral
stands, and the owner's route choice is pending. If neither route has run by
2027-01-05, the status line above is
restated as blocking and the checklist item stays unchecked; silence or the
passage of time never turns it into a pass.
