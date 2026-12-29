# Spec: launch with `cf` instead of Wrangler

## Commands

- `cf` 1.4.0 is pinned in `tools/cf-cli` (its own workspace package, keeping `cf`'s `vite@7` peer out of the rest of the workspace) and spawned by path from `tools/launch/cf.ts` (`tools/cf-cli/node_modules/.bin/cf`), so CI and the owner run the same parsed output shapes.
- `pnpm launch:login` checks `cf auth list` and `cf auth whoami --json --profile <profile>`, then runs `cf auth activate <profile> <repoRoot>` (default `luandro`, overridable with `LAUNCH_PROFILE`). It binds the launch directory to the profile so `cf` commands in this clone use it. If `cf` is missing, the profile does not exist, the profile is signed out/expired, or a token overrides it, it prints an actionable instruction and fails without binding credentials.
- `pnpm launch:test`, `launch:live`, `launch:back` strip every inherited credential (`CLOUDFLARE_API_TOKEN`, `CF_API_TOKEN`, `CLOUDFLARE_API_KEY`, `CF_API_KEY`, `CLOUDFLARE_EMAIL`, `CF_EMAIL`) before `launch.ts` loads, and pass `CLOUDFLARE_AUTH_PROFILE` to `cf` children. `account()` refuses when `cf auth whoami --json` reports `profile.overridden` (a token in `.env` or the environment) and when `CLOUDFLARE_ACCOUNT_ID` is not among the profile's accounts. No owner-facing online command invokes Wrangler directly; `cf` delegates the build/dev-server work to the installed Cloudflare build tool when needed.

## Command translation (Wrangler -> `cf` 1.4.0)

All API commands return the unwrapped `result` as JSON on stdout; `result_info` goes to stderr. `--json` is not a valid flag on API commands.

| Current (`tools/launch/cloudflare.ts`) | Replacement |
|---|---|
| `wrangler whoami --json` | `cf auth whoami --json` (`authenticated`, `tokenValid`, `profile`, `accounts`, optional `error`) |
| `wrangler d1 list --json` | `cf d1 list` (array) |
| `wrangler d1 create <name> --location enam` | `cf d1 create --name <name> --primary-location-hint enam` |
| `wrangler d1 time-travel info <name>` | `cf d1 time-travel get-bookmark <uuid>` |
| `wrangler d1 time-travel restore <name> --bookmark <b>` | `cf d1 time-travel restore <uuid> --bookmark <b> --force` |
| `wrangler d1 migrations apply DB -c <config> --remote` | `cf d1 migrations apply <uuid> --dir <migrations_dir>` |
| `wrangler d1 execute ... --remote --command <sql>` | `cf d1 query <uuid> --sql <sql>` |
| `wrangler d1 execute ... --remote --yes --file <sql>` | `cf d1 query <uuid> --sql:file <sql>` |
| `wrangler deploy -c <config> --autoconfig false --message <msg>` | `cf deploy --force --message <msg>` (with `WRANGLER_OUTPUT_FILE_PATH` still honored for the deploy report; `putOnline` checks `workers deployments list` and refuses when the current deployment has a traffic split) |
| `wrangler deployments list --name <name>` | `cf workers deployments list --worker <name>` (`{deployments:[...]}`, **newest first**) |
| `wrangler versions list --name <name>` | `cf workers versions list --worker <name>` (`{items:[...]}`, `created_on` top-level) |
| `wrangler rollback <version> --name <name> --yes --message <msg>` | `cf workers deployments create --worker <name> --body '<json with strategy, versions and annotations>'` |

`cf d1` requires a database UUID v4 (not a name or binding); `cloudflare.ts` already resolves names to UUIDs from `cf d1 list`.

## Configuration

`cf deploy` / `cf build` / `cf dev` require `cloudflare.config.ts`; they do not read `wrangler.json` and have no `-c` or `--autoconfig false` flag. The launch config writer generates:

- `cloudflare.config.ts` (worker name, entrypoint, compatibilityDate, workersDev, previewUrls, observability, assets, D1 binding, optional domains);
- `wrangler.config.ts` (`define: { __BUILD_INFO__ }`, `assetsDirectory`) for the Wrangler build tool that `cf` delegates to;
- a `package.json` and `node_modules` link in the scratch directory so `cf` finds the installed Cloudflare build tool and `wrangler/experimental-config` resolves.

## Account and safety gates

`account()` checks `cf auth whoami`'s `authenticated`/`tokenValid`, refuses when `profile.overridden` is true (an API token in `.env` or the environment beats the profile), and refuses a `CLOUDFLARE_ACCOUNT_ID` that is not among the profile's accounts. It keeps the existing "pick an account with CLOUDFLARE_ACCOUNT_ID" behavior and the `confirm("Go on?")` / `confirm("Go back?")` gates unchanged. `goBack` picks the deployment before the current version first went online (so going back twice works). `cf d1 time-travel restore` requires `--force` non-interactively; the rollback equivalent creates a 100% percentage deployment on the previous version with the `launch:back` annotation. Content SQL is sent with `cf d1 query --sql:file`; D1's 100 KB limit applies per SQL statement.

`CF_SEND_TELEMETRY=false` replaces `WRANGLER_SEND_METRICS=false`; `CF_QUIET=1` replaces `WRANGLER_HIDE_BANNER=true`.

## Local development

`launch:local` and `launch.test.ts` keep using the installed Wrangler dev server for local emulation because `cf dev` itself delegates to it and `cf d1 query` has no `--local` equivalent (use `cf d1 raw` locally). No owner-facing online command calls Wrangler directly.

## Out of scope

Migrating the separate `tools/web-preview` project, changing the Expo web export, or changing the D1 database schema.
