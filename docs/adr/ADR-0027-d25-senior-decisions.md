# ADR-0027. Senior-agreement decisions

- **Decision register:** D-25
- **Status:** approved — owner, 2026-12-12 (the recorded approval is the owner's comment on PR #94 naming head 83a18d7)
- **Date:** 2026-12-12
- **Deciders:** owner (decision pending)
- **Phase gate:** 00
- **Reversal cost:** low; revert the policy text and the standing exception
- **Related:** [decision register, D-25](../../planning/decisions.md); [ADR-0026](ADR-0026-d24-auto-merge.md) (D-24); [approval list](../security/APPROVAL-LIST.md); [AGENTS.md](../../AGENTS.md)

## Context

D-24 lets an agent merge a qualifying PR when two seniors agree. Some routine questions still stop for the owner even when both seniors agree and no human-only risk is present.

The owner asked in chat to settle such questions by senior agreement and to escalate to a human only when needed.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Owner decides every listed question | Maximum owner control over every listed question | Owner round trip on routine questions | Owner decision |
| Seniors settle listed questions under D-24 conditions | Qualifying questions move without an owner round trip | D-24 conditions and the human-only list must hold | Approved by the owner on 2026-12-12 (PR #94) |

## Decision

This decision extends D-24. It applies only when all D-24 conditions hold at the exact head, except the single rule each item below lifts: two seniors from different families review in fresh sessions that wrote no commit on the PR, each ends with `VERDICT: MERGE`, CI is green on a run against current `main`, `mergeStateStatus` is CLEAN, and review threads are resolved.

When the two seniors agree, they may also settle these questions without the owner:

- a. Open questions marked "Owner" in a feature `intent.md` or `spec.md`, when the answer does not fall in the human-only list below. Write the answer into the feature docs. If it is a lasting choice, add a new decision as `proposed` and note "settled by senior agreement under D-25".
- b. Dependency and lockfile changes, including Dependabot PRs. Lifts only the D-24 stop-list entry "dependency or lockfile changes, including Dependabot PRs"; every other D-24 condition and stop-list entry still applies. Both seniors must check that the license is compatible with MIT, that the package is maintained, and that `pnpm audit` shows no new high or critical advisory.
- c. Lifts only the red-first evidence condition, and only for work already merged to main; any new behavior change still needs a red test first. Item 12 test-first exceptions on already merged work, and correcting a test expectation that was wrong. Never weaken a correct test.
- d. Dismissing a code-scanning alert only as a false positive, with written evidence that the flagged code cannot be exploited or is not a real secret. Write the reason in the dismissal and in the PR. A finding that is a real secret or a real vulnerability is never dismissed, including in test code; a real secret goes to the owner (approval list item 2).

D-25 never covers approval-list items 1-6, 8, 10, 11 and 13 (secrets and tokens, spending or payment methods, accounts and cloud resources, deploys, store publication, DNS, repository visibility, production and legacy production data, tenancy and auth changes, telemetry and personal data); accepting visual baselines or other visual judgment; removing, skipping or weakening any check, gate, hook, required job, review step or correct test; edits to the approval list, D-24, D-25, ADR-0026, ADR-0027 or the AGENTS.md auto-merge section; or changing any decision status.

Escalate to the owner if either senior ends with `NEEDS-HUMAN`, if the two seniors still disagree after two delta rounds, or if a question touches the human-only list. Record the question in [docs/human-todo.md](../human-todo.md) and keep working on other tasks.

## Evidence

Owner statement in chat on 2026-12-12: senior agreement should carry the decision, with escalation to a human only when needed.

## Consequences

If approved, qualifying listed questions can be settled without the owner when all D-24 conditions hold except the single rule each item lifts. Human-only items and unresolved senior disagreement still go to the owner.
