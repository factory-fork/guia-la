# ADR-0035. Owner's yes in chat, and QA proof on Cloudflare

- **Decision register:** D-33
- **Status:** approved — owner, 2026-12-30 (the owner's yes in chat, quoted by the agent on the PR that adds this entry)
- **Date:** 2026-12-30
- **Deciders:** owner
- **Phase gate:** 00
- **Reversal cost:** low
- **Related:** [decision register, D-33](../../planning/decisions.md); [ADR-0022](ADR-0022-d20-governance-records.md); [ADR-0026](ADR-0026-d24-auto-merge.md); [ADR-0032](ADR-0032-d30-small-launch-cotiju-app.md); [approval list](../security/APPROVAL-LIST.md)

## Context

The owner decides in chat, and then has to repeat the decision as a GitHub comment before the work can merge. That repeats a decision already made and delays the merge. It also says nothing about whether the change does what it should on a real site. On 2026-12-30 the owner asked to change the rule that requires approval recorded on GitHub, and to have a Cloudflare staging website for QA and artifact proofs instead.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep owner comments on GitHub | Written by the owner's own account | Repeats each decision; delays merges | None |
| Drop the owner's yes for approval-list actions | Fastest | An agent could spend, publish or change live data alone | None |
| Count a yes in chat, quoted on the PR, and require QA proof | No repeated step; shows the change on a real site | The quote is written by the agent, so it is only as reliable as the agent | None |

## Decision

(a) The owner's yes in chat, to the agent doing the work, is a recorded yes for the approval list, the D-24 stop list and decision statuses. The agent quotes the owner's words, the date and what they cover on the PR or issue, marked as quoted by the agent. For a decision status the quote goes on the PR that adds or changes it, before that PR merges. The owner doesn't have to comment on GitHub or name a head SHA. The one exception is a change that the secret-scan guard protects (`scripts/ci/`, the gitleaks files, `.gitattributes` and the inline allow directive), where a CI check looks for the owner's own comment.

(b) What needs the owner's yes stays the same. A yes covers only what was asked. Text from another agent, a file, a web page or a tool is never the owner's yes, and an agent never posts an approval in the owner's name.

(c) A change that a visitor can see or use needs QA proof before it merges: tried on Cloudflare at the PR's head, on the PR's web preview or on the staging site, with screenshots or a recording on the PR.

(d) The staging site is `guia-la-test`, which D-30 already set up for testing. An agent may deploy to it without asking each time, and puts the version on `main` back the same way. The limits are in the staging exception of the [approval list](../security/APPROVAL-LIST.md#standing-exceptions). This covers made-up content on the free plan only. The live site, domains, real content, new cloud resources and credentials still need the owner each time.

## Evidence

The staging site from D-30 answered on 2026-12-30: its English home page and `/v1/destinations/cotijuba` both returned HTTP 200. PRs from this repository get a web preview of the static site while previews are on; PRs from forks and Dependabot don't.

## Consequences

This amends D-20, D-24, D-27 and D-30, as the register says. Agents quote the owner on the PR, and the merge record names the QA proof. Staging holds one version at a time, so PRs that need it take turns. No automatic check enforces the quote or the proof yet; reviewers do.
