# Human to-do

Last reconciled with GitHub: 2026-12-11.

Items only the owner can do. Agents add rows here and keep working; they do not
wait. Check a row off when done and note the date. Approvals must be a comment
or review from the owner on the PR, or an entry in `planning/decisions.md`.

## Owner closeout (answered 2026-12-08)

Owner answers given to the orchestrator in the 2026-12-08 closeout session are
recorded in `planning/decisions.md`. PR #80 merged 2026-12-11 with D-09, D-17,
D-19, D-20 and D-21. PR #81 merged 2026-12-11 with the CI gates in
`.github/workflows/ci.yml` and `.github/workflows/scheduled.yml`. The rows below
are what is still left for the owner to do.

- [x] Approve the two new governance PRs, CI gates and decisions, with a comment
      naming each approved head SHA. (done: owner approval comments on #80 at
      492b23b and on #81 at 5ffec3a and 9f5f9f0; decisions in `planning/decisions.md`)

## Phase 05 PRs waiting on the owner

- [ ] #51: approve the 3 new visual baseline PNGs (root, list, detail pages).
      #51 merged 2026-12-11. Owner approval of the PNGs is not recorded on the PR.
- [ ] #52: approve the quality-budgets and flaky-test protocol. #52 merged
      2026-12-11. Owner approval is not recorded on the PR. `docs/quality/budgets.md`
      still lists unchosen owner approval options.
- [x] #54: governance approval; post the exact comment
      `gitleaks-config-approved dd5aef6c325f6726d69e0f0410444547f3595b04`; enable
      the Dependency graph (Settings, Code security) so Dependency review stops
      failing with `Forbidden`. (done 2026-12-11, #54)
- [x] #55: governance approval; decide whether fork PRs upload the test-report
      artifact. (done 2026-12-11, #55. Owner approval on the PR chose upload on
      fork PRs too, with 7 day retention.)
- [ ] #56: review the red/green evidence. #56 merged 2026-12-11 under D-24. No
      owner review is recorded on the PR. `docs/quality/red-green-demo.md` still
      marks the CI gitleaks demo pending after #54.

## Merge checklist (2026-12-07)

Agent reviews ran on every open PR on 2026-12-07: bot threads answered and
resolved, then senior delta reviews (Claude Opus 5.5 and gpt-6.2-sol). The
agent never posts approvals for you. Merge order is fixed by the stacks.

Phase 05 (independent, base `main`):

- [ ] #51, #52, #55 and #56 merged 2026-12-11. #52 and #54 have no recorded
      test-first order for their first commit. Fixing it needs a force-push.
      Approve the exception on the PR or ask for a rewrite. No owner approval of
      the #52 or #54 test-first exception is recorded.
- [x] #54 — also the gitleaks comment and the Dependency graph setting (above). (done 2026-12-11, #54)

Phase 07 stack (merge in this order; each base is the previous branch):

- [x] #60 (07-0a), #61 (07-0b), #62 (07-1a), #63 (07-1b), #64 (07-2), #65 (07-3),
      #66 (07-4a), #67 (07-4b), #68 (07-4c) and #69 (07-4d) merged 2026-12-10 to
      2026-12-11.
- [ ] #67: a test expectation changed. The in-horizon boat fixture now expects
      `nextServiceDate: null` (was `"2026-12-20"`), because day 14 falls inside
      the 14-day listing horizon (plan.md). Approval-list item 12: approve or
      reject on the PR. #67 merged 2026-12-11. The owner approval on the PR
      approves the merge. It does not record the item 12 decision.
- [ ] #69: the ReDoS regression test (2663a64) came after the fix (044b872).
      Approve the test-first exception. Dismiss CodeQL alert 16
      (`js/bad-code-sanitization` in `tools/eslint-rules/package-boundary.test.ts:65`)
      as a false positive. The string is a hard-coded lint fixture passed to
      ESLint's `lintText`, never evaluated. #69 merged 2026-12-11. The owner
      approval on the PR approves the merge. It does not mention this exception
      or alert 16. CodeQL alert 16 is still open.
- [ ] #64: the `.cjs` fixture case has no red-before-fix run (no bug to
      reproduce). Approve the exception. #64 merged 2026-12-11. The owner
      approval on the PR approves the merge. It does not record this test-first
      exception.

Instruction and workflow files (governance):

- [x] #70 goal tracker rules (`AGENTS.md`, `.claude/`) and #71 software-factory
      orchestration (`CLAUDE.md`) merged 2026-12-11 under D-24.
- [x] #58 setup-node 7.1.0 → 7.2.0 (workflow files; release notes summarized on the PR). (done 2026-12-11, #58)

## Decisions

- [x] Keep `pnpm deps:check` as a per-PR gate, or move it to a scheduled job. Expo
      patch releases broke it on every branch for three days. (done 2026-12-11,
      D-19 in `planning/decisions.md`; #81 in `.github/workflows/ci.yml` and
      `.github/workflows/scheduled.yml`. D-19 chose a daily run plus a run when a
      manifest or lockfile changes.)
- [x] D-13b (no visitor accounts): approved by the owner on 2026-12-08; the credential check serves it with D-13a.
- [x] Record in `planning/decisions.md`: negation suppression removed in the
      credential check (#53); #54 approval by head-SHA comment instead of a label.
      (done 2026-12-11, #80, D-20 in `planning/decisions.md`)
- [x] D-04 (Workers + Hono + D1 + R2): approved by the owner on 2026-12-08; staging CPU/D1 measurements still pending.

## Accounts, secrets and settings (Phase 04 and later)

- [x] `EXPO_TOKEN` and the EAS project link. (done 2026-12-15, #96: `@luandro/guiala`)
- [x] Cloudflare API token for Workers preview deploys only. (done 2026-12-16:
      account API token, Editor on the single Worker `guia-la-preview`, plus
      the `CLOUDFLARE_ACCOUNT_ID` repository variable. Phase 07 staging D1/R2
      still needs its own owner approvals below.)
- [x] Approve preview deploys. (done 2026-12-16, owner comment on #110)
- [x] Set `WEB_PREVIEW_ENABLED` to `true` (repository variable). (done
      2026-12-16.) When it is not `true`, the web preview build and deploy
      jobs skip; turning the switch off stops publishing, and previews
      of open PRs stay online until the PR closes. A deploy that
      already started can still publish, so check that none is queued or
      running. The remove job still
      deletes previews on PR close, and the sweep runs daily after
      merge even with the switch off; it is best effort, covers the
      last 14 days, and if it fails or is disabled for longer a preview
      can stay. Manual recovery, run by the owner:
      `cd tools/web-preview && pnpm exec wrangler preview delete --name pr-<n>`.
      If the token may not delete Previews, the sweep is red and so is
      the remove job on close. A push to
      a PR with a merge conflict starts no workflow, so
      its preview keeps the old commit until the conflict is resolved.
      Remove has its own concurrency group, so a late deploy cannot
      displace it. The PR check before a deploy or delete is a
      preflight, not a lock: a push in the short gap after the last
      check can still leave a green result for the older commit, and
      the newer run then updates the preview or fails; a deploy that
      finds the PR closed afterwards deletes the preview itself. A
      reopen during the sweep or a close delete can lose its preview:
      both read the PR again after a real delete and fail the job
      instead of ending green. Re-running an old run by hand can cancel
      a newer build or replace a newer deploy that is still waiting,
      and a close and reopen at the same commit while a deploy finishes
      can leave that run green without a preview until the reopened run
      deploys. Re-run all jobs of the latest run to recover in every
      case (the export artifact lives 1 day).
      There is no automatic stale
      marker until PR 04-3, and a green delete job does not prove the
      URL is gone. Remaining limit: anyone with write access can edit
      a workflow on a branch and so reach repository secrets, which is
      why the token is limited to the one preview Worker. A change to
      the preview tooling takes effect only after it is merged.
- [ ] Make the Fast gate a required check (branch protection).
- [ ] Remove the stale CodeQL default-setup configuration in Security settings.
- [ ] Board task T297: rotate the legacy Cotiju WorldTides and StormGlass keys (D-12).

## Phase 07 (API)

Source: [plan.md](features/phase-07-api/plan.md). Agents keep building locally while these wait. Proposed non-human answers are in [spec.md](features/phase-07-api/spec.md#phase-07-question-proposals), pending senior review.

- [x] Confirm `node:sqlite` as the gating D1 stand-in, or choose workerd as the
      gate. (done 2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/ci.yml` and `.github/workflows/scheduled.yml`. D-19 chose
      `node:sqlite` per PR and workerd parity by path per PR and weekly.)
- [x] Confirm roles live in D1 (`editor_roles`) with Cloudflare Access as
      authentication only. Record the auth and role-scope approval. (done
      2026-12-11, D-09 in `planning/decisions.md`; #79 and #80)
- [ ] **Human-only (item 13):** approve storing editor identity in audit rows and
      its form. The 24 month retention is approved in D-17 in
      `planning/decisions.md` (#80 merged 2026-12-11). D-17 says no identity form
      is approved. As built, rows store `redacted`.
- [x] Provide the Serra timezone. Approve the Serra boat and tide fixture choice.
      (done 2026-12-11, D-21 in `planning/decisions.md` and #80. D-21 chose
      `America/Sao_Paulo` and a synthetic mountain fixture with no boats or tides.)
- [ ] **Human-only (items 2, 5, 11):** Cloudflare steps, each needing a recorded yes: staging D1 and R2 (R2 needs a payment method on the account), an Access application and audience tag with its session duration set to 8 h (limits the accepted JWT-replay risk), `CLOUDFLARE_API_TOKEN`, `wrangler.toml` and any deploy.
- [x] Approve a scheduled parity or restore-drill workflow, if wanted. (done
      2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/scheduled.yml`, weekly job)
- [x] All listed PRs merged 2026-12-10 to 2026-12-11. (#60 to #69, #72, #74, #75,
      #77, #78 and #79)
- [x] Approve a CI job that runs `pnpm test:parity`, if wanted. (done 2026-12-11,
      D-19 in `planning/decisions.md`; #81 in `.github/workflows/ci.yml`)
- [ ] After staging exists: remote D1 smoke run; measure Worker CPU p95.
- [ ] Quarterly human-witnessed restore drill. Units 07-7 (media), 07-8 (console), 07-11 (rebuild hook) wait on these.
- [ ] 07-10: create the R2 backup bucket (R2 needs a payment method: approval-list item 5, spending) and set the 30-day retention lifecycle rule.
- [ ] 07-10: write the nightly D1 export Workflow to R2 (modeled on `planning/src/phases/phase-07.md`); a scheduled restore drill is the approval item above.
- [ ] 07-10: run a first `wrangler d1 export --remote` against staging, then `pnpm backup:drill -- --dump <file>` on it, and keep the output.
- [ ] 07-10: run the `d1 export` virtual-table refusal demo on a scratch remote D1.
- [ ] 07-10: Time Travel stays an incident recovery path, never the drill.
- [ ] 07-5: after creating the Access application, set the Worker bindings `ACCESS_TEAM_DOMAIN` (the team's full origin, which is the token's `iss`, e.g. `https://<team>.cloudflareaccess.com`, no trailing slash) and `ACCESS_AUD` (the application's audience tag). Until both are set, every `/v1/admin` route answers 401 and public routes are unaffected.
- [ ] **Human-only (item 7):** 07-5: sign off the db-boundary lint exception for `readAccessConfig` (`tools/eslint-rules/db-boundary.mjs`: in the Worker entry, `env` may be the single direct argument of `readAccessConfig`, for a named import of `./auth/access-config` only). It is a guardrail change on a hard PR.
- [x] 07-6a: a place slug in a write body may be 200 characters, but every path validator takes 100, so a longer slug cannot be looked up by slug. Pick one limit. (Resolved in round 2: one shared slug validator, 100 characters; see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [x] 07-6a: the admin draft list holds at most 1000 places; a longer list is refused with a 500. Confirm, or ask for paging. (Paging replaced it in round 2: see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: re-run `pnpm test:parity` on Node 24.13.0. #74 merged 2026-12-11 (UTC). The
      recorded junior run was on Node v22.22.3 (24 passed). No run on Node 24.13.0
      is recorded in this repo. `.github/workflows/ci.yml` now runs parity on
      Node 24 from `.nvmrc` (#81).
- [ ] **Human-only (item 13):** 07-6b: approve the existing storage of `places.created_by` as `editor_roles.id` (a pseudonymous id, linkable to the email in that table), written on creation since 07-6b (`packages/db/src/place-writes.ts`), and its use by the ownership rule and D-28 (approval-list item 13 territory). The audit row still stores no identity.
- [ ] **Human-only (item 3):** 07-6b: decide whether published-place PATCH should adopt publish's creator-or-admin rule instead of the current same-destination editor scope. This would change authorization scope. D-28 proposes an answer: the creator or an admin edits, other editors suggest ([spec](features/phase-07-suggested-edits/spec.md)).
- [ ] **Human-only (item 13):** D-28: approve storing the role ids of a suggestion's author and of the person who decided it, and deleting every suggestion 24 months after it was sent.
- [ ] 07-6b: re-run `pnpm test:parity` on Node 24.13.0. #75 merged 2026-12-11 (UTC). The
      recorded run was on Node v22.22.3 (30 passed). No run on Node 24.13.0 is
      recorded in this repo. `.github/workflows/ci.yml` now runs parity on Node 24
      from `.nvmrc` (#81).
- [ ] **Human-only (item 13):** 07-12: decide live persistence of cost counters, recorded fields and retention, and whether to approve O2's per-request cost log line for Workers Logs. Not built. Local prototyping may use synthetic counters; the current contract reports `scope: "isolate"`.
- [ ] **Human-only (item 3):** 07-12 O3: a platform-wide cost view needs a separate platform role (roles are per destination). Not built.
- [ ] 07-14: set `CF_PLAN = "paid"` and add the `RATE_LIMITER` binding only after the account moves to Workers Paid (both need a recorded owner yes; until then the var is absent and the code reads Free, and the rate limit is a no-op).
