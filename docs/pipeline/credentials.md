# Pipeline credentials

Credential inventory for the CI and native build pipeline. This file records
names, locations and owners only. It never records a value, and no value may
be copied into it.

Profiles and Expo Workflows live in `apps/app/eas.json` and
`apps/app/.eas/workflows/`. The budget and cadence decisions are D-08 and
D-16 in `planning/decisions.md`; the phase plan is
`docs/features/phase-04-ci/plan.md`.

## Inventory

| Name | What it is | Where it lives | Who creates it | Used by | Status |
| --- | --- | --- | --- | --- | --- |
| `EXPO_TOKEN` | Expo access token for the EAS CLI | GitHub Actions secret `EXPO_TOKEN` (repository Settings > Secrets and variables > Actions) | Owner, from the Expo account access-token page | EAS CLI in GitHub Actions (04-7); a local `eas workflow:run` uses the owner's `eas login` session instead | created 2026-12-12 (GitHub secret) |
| `CLOUDFLARE_API_TOKEN` | Cloudflare account API token for Workers deploys, limited to Editor on the single Worker `guia-la-preview`; paired with the non-secret `CLOUDFLARE_ACCOUNT_ID` repository variable | GitHub Actions secret `CLOUDFLARE_API_TOKEN`; the account id is a repository variable, not a secret | Owner, in the `luandro` Cloudflare account | Web preview workflow (04-2) only | created 2026-12-16, for previews only |
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude Code OAuth token for the RevEngine review workflow | GitHub Actions secret `CLAUDE_CODE_OAUTH_TOKEN` | Owner, with `claude setup-token` | `.github/workflows/review.yml` | exists |
| `extra.eas.projectId` | Expo project identifier; not secret, but it records an account linkage | `apps/app/app.config.ts`, with `owner` and `slug` for the same project | Owner; the project is `@luandro/guiala` on the owner's personal Expo account (approved on PR #96, instead of the organization in D-16) | EAS builds and workflows | created 2026-12-15 |
| GitHub repo link in the Expo dashboard | Repo-to-Expo link that enables `on.push` and `on.pull_request` in Expo Workflows | Expo dashboard project settings | Owner | Not used: the Expo Workflows here are manual-only | not needed |
| Android upload keystore | Signing key for Android builds | EAS-managed; generated on the first Android build and stored by Expo, never in this repo | EAS, in the owner's Expo account. The first non-interactive Android build (2026-12-15) finished, so CI has usable signing credentials. How the keystore was first created is not verified | Android device builds | in use since 2026-12-15 |
| Apple credentials | Apple Developer account, certificates and provisioning profiles | Apple Developer account and the EAS credentials store | Owner | Real-device iOS and TestFlight builds; simulator builds need none | not needed |

Apple credentials stay `not needed` until the owner decides on the Apple
Developer Program ($99/year); iOS simulator builds do not use them. The
GitHub repo link stays `not needed` while the Workflows have no `on` key.

## Rules

- A credential value never appears in this repository, in logs, in PR text or
  in an agent prompt. Agents reference names only.
- An agent stops and asks the owner when a PR first needs a credential
  (D-16). Creating a secret, linking an account and changing a plan are owner
  actions.
- Missing secrets fail closed. Guard scripts call
  `scripts/require-env.sh NAME...`, which exits 1 and names what is absent.
- Check existing secret names, never values, with `gh secret list`.
- Current state (2026-12-16): `CLAUDE_CODE_OAUTH_TOKEN`, `EXPO_TOKEN` and `CLOUDFLARE_API_TOKEN` exist as GitHub secrets; `CLOUDFLARE_ACCOUNT_ID` exists as a repository variable. The Cloudflare token was created on 2026-12-16 and is an account API token limited to Editor on the Worker `guia-la-preview`, for web previews only. `extra.eas.projectId` is in `apps/app/app.config.ts` and names `@luandro/guiala`. Do not run `eas init` again.
