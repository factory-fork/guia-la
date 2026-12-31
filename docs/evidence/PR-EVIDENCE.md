# PR evidence contract

Every PR body carries evidence, using the headings of
[.github/PULL_REQUEST_TEMPLATE.md](../../.github/PULL_REQUEST_TEMPLATE.md).
Empty sections block merge. The contract comes from the Phase 00 playbook
([planning/src/phases/phase-00.md](../../planning/src/phases/phase-00.md)).

## Wording rules (claim vs evidence)

- Never write "passed", "works", or "verified" unless a run exists and is
  quoted in this PR. No run, no such word.
- List only commands that were actually run. Quote their output verbatim.
  Do not retype output from memory.
- Redact secrets and personal data in every excerpt and every artifact —
  quoted output, screenshots, recordings, reports. Evidence must not leak
  either.
- A green check mark with no quoted command is a claim, not evidence.
- If a check did not run, write "not run" and say why. That answer is
  acceptable. A hidden gap is not.
- Any behavioral claim ("the export builds", "isolation holds") needs at
  least one artifact: screenshot, recording, report, or link.

## Canonical format — the template headings

The Markdown headings of
[.github/PULL_REQUEST_TEMPLATE.md](../../.github/PULL_REQUEST_TEMPLATE.md)
are the canonical format. Same section names, same order:

**Summary · Phase-task · Commands run · Artifacts · Risks · Docs updated ·
Next unblocked · Review tier.**

An empty section is never acceptable — write the placeholder instead:

- **Commands run** → `not run — <why>`
- **Artifacts** → `none (docs-only)` when the PR is docs-only, otherwise
  `none (no behavioral claim)`
- **Docs updated**, **Next unblocked** → `none`

Until a CI check exists, the empty-section and wording rules are enforced by
review, per the PR cycle in AGENTS.md.

Sections:

- **Summary** — one paragraph, what and why.
- **Phase-task** — the PR unit from the phase playbook, as `PR NN-M <name>`.
- **Commands run** — real runs only, each with a verbatim output excerpt.
- **Artifacts** — at least one for any behavioral claim; `kind` is one of
  `screenshot`, `recording`, `report`, `link`.
- **Risks** — what could still be wrong.
- **Docs updated** — files this PR changed or had to update, or `none`.
- **Next unblocked** — the PR unit this work unblocks, or `none`.
- **Review tier** — one of, per AGENTS.md: "Non-hard
  (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT` merge;
  governance files need owner approval except under D-24" or "Hard PR: full cycle".

The YAML block below is an optional illustration only — the headings above
are the contract:

```yaml
summary: one paragraph, what and why
phase-task: "PR 00-3 AGENTS.md"
commands:                        # only commands actually run, with real excerpts
  - run: <command>
    excerpt: "<verbatim output lines>"
artifacts:                       # at least one for any behavioral claim
  - kind: screenshot|recording|report|link
    path: docs/evidence/2026-12/...
risks: what could still be wrong
docs-updated: [AGENTS.md]
next-unblocked: "PR 01-2 entity matrix"
```

## QA proof

A change that a visitor can see or use is tried on Cloudflare before it merges
(D-33). A local run or a green CI check doesn't replace this.

1. Open the change at the PR's head. Use the PR's web preview for layout and
   text. Use the staging site (`pnpm launch:test`, see
   [launch.md](../runbooks/launch.md)) when the change needs the API, the
   database, the offline copy or a browser permission, or when the PR has no
   web preview or an old one.
2. Go through each changed flow once on a phone-sized screen and once on a
   desktop-sized one, including what happens when it fails or is refused.
3. Put this in a PR comment, linked under **Artifacts**: the address, the head SHA it served and how
   you checked that, a screenshot for each state, and a recording when the
   change is about movement or steps. Don't commit these files to the PR's
   branch: that moves the head that you tried.
4. Say what you could not try there, and why. That doesn't replace the proof: a
   changed flow without it, such as one that exists only in the phone apps,
   isn't merged. Ask the owner what to do.

Any push makes the proof old: do it again at the new head. Staging holds one
version at a time and only made-up content. Say on the PR when you take it, and
put `main` back when you finish. The
[approval list](../security/APPROVAL-LIST.md#standing-exceptions) says when to
ask the owner before you deploy there, for example for a PR from a fork. For a
branch that touches a database migration, the owner runs the deploy and the
way back too: deploying `main` again doesn't undo a migration.

A PR that changes nothing a visitor can see or use writes `QA proof: not needed` and why.

## Where artifacts live

Put durable artifacts, except QA proof, under `docs/evidence/YYYY-MM/<pr-slug>/` (for example
`docs/evidence/2026-12/pr-06-evidence-rules/`). Commit them with the PR.
Link them from the `artifacts` list. Do not describe an artifact without
linking it.
