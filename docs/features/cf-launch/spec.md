# Spec: launch with `cf` instead of Wrangler

## Commands

- `cf` 1.4.0 is pinned in `tools/cf-cli` (its own workspace package, keeping its dependencies out of the rest of the workspace) and spawned by path from `tools/launch/cf.ts` (`tools/cf-cli/node_modules/.bin/cf`), so CI and the owner run the same parsed output shapes. Nothing else stands in for it: with no pinned binary, `cfBinary()` fails with the instruction to run `pnpm install --frozen-lockfile` instead of taking a `cf` from PATH (`LAUNCH_CF_BIN` replaces it for tests only), and a `cf` that cannot start fails as "could not run" with the same instruction.
- `pnpm launch:login` checks `cf auth list` and `cf auth whoami --json --profile <profile>`, then runs `cf auth activate <profile> <repoRoot>` (default `luandro`, overridable with `LAUNCH_PROFILE`). It binds the launch directory to the profile so `cf` commands in this clone use it. If `cf` is missing, the profile does not exist, the profile is signed out/expired, or a token overrides it, it prints an actionable instruction and fails without binding credentials. A missing `cf` prints the same `pnpm install --frozen-lockfile` instruction as the launch commands, with no stack trace. When `whoami` prints no JSON, it shows what `cf` said before advising re-authentication. For a missing profile it also says that a token in a `.env` file has to be removed first, because `cf auth create` loads `.env`. When `cf` could not verify the sign-in (`tokenValid: null` and no accounts, with exit code 0), login binds nothing, and `account()` stops with the same reason. The launch commands name their profile and don't read the binding, so with `LAUNCH_PROFILE` set login says to put it in front of every launch command.
- `pnpm launch:test`, `launch:live`, `launch:back` strip every inherited credential (`CLOUDFLARE_API_TOKEN`, `CF_API_TOKEN`, `CLOUDFLARE_API_KEY`, `CF_API_KEY`, `CLOUDFLARE_EMAIL`, `CF_EMAIL`) before `launch.ts` loads, and pass `CLOUDFLARE_AUTH_PROFILE` to `cf` children. `account()` refuses when `cf auth whoami --json` reports `profile.overridden` (a token in `.env` or the environment) and when `CLOUDFLARE_ACCOUNT_ID` is not among the profile's accounts. A `whoami` that fails is shown as it is: signed out, `cf` answers with JSON (`authenticated: false`), and only that answer is reported as not signed in. No owner-facing online command invokes Wrangler directly; `cf` delegates the build/dev-server work to the installed Cloudflare build tool when needed.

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
| `wrangler deploy -c <config> --autoconfig false --message <msg>` | `cf deploy --message <msg>`, with `--force` only when the owner passes `--replace-settings` (with `WRANGLER_OUTPUT_FILE_PATH` still honored for the deploy report; `putOnline` checks `workers deployments list` and refuses when the current deployment has a traffic split, and `cf` 1.4.0 itself cancels the deploy, traffic unchanged, when a split starts after that check because nobody can answer its prompt) |
| `wrangler deployments list --name <name>` | `cf workers deployments list --worker <name>` (`{deployments:[...]}`, **newest first**) |
| `wrangler versions list --name <name>` | `cf workers versions list --worker <name>` (`{items:[...]}`, `created_on` top-level) |
| `wrangler rollback <version> --name <name> --yes --message <msg>` | `cf workers deployments create --worker <name> --body '<json with strategy, versions and annotations>'` |

`cf d1` requires a database UUID v4 (not a name or binding); `cloudflare.ts` already resolves names to UUIDs from `cf d1 list`.

## Configuration

`cf deploy` / `cf build` / `cf dev` require `cloudflare.config.ts`; they do not read `wrangler.json` and have no `-c` or `--autoconfig false` flag. The launch config writer generates:

- `cloudflare.config.ts` (worker name, entrypoint, compatibilityDate, workersDev, previewUrls, observability, assets, D1 binding, the `SCHEDULED_JOBS` setting, the weather cron while the weather is on, optional domains);
- `wrangler.config.ts` (`define: { __BUILD_INFO__ }`, `assetsDirectory`) for the Wrangler build tool that `cf` delegates to;
- a `package.json` and `node_modules` link in the scratch directory so `cf` finds the installed Cloudflare build tool and `wrangler/experimental-config` resolves.

`cf` 1.4.0 can't take a cron away: `@cloudflare/config` drops an empty list of schedules, where Wrangler sent it as "remove all", and `cf workers triggers deploy` uses the same conversion. So after the weather is turned off, the cron of an earlier launch stays until someone deletes it in the dashboard. While that version is online the cron starts nothing: the same launch sets `SCHEDULED_JOBS` to `off`, and the Worker entry refuses the cron before it touches the database. Going back from there to a version with the weather on starts the requests again, so the runbook says to delete the cron when turning the weather off.

## Account and safety gates

`account()` checks `cf auth whoami`'s `authenticated`/`tokenValid`, refuses when `profile.overridden` is true (an API token in `.env` or the environment beats the profile), and refuses a `CLOUDFLARE_ACCOUNT_ID` that is not among the profile's accounts. The account it validated is then passed as `CLOUDFLARE_ACCOUNT_ID` in the environment of every `cf` child that `putOnline` and `goBack` start after it, the deploy in the scratch directory and every restore included, so no child picks an account on its own: `cf` 1.4.0 reads that variable before a `.env` file in its working directory, before `cloudflare.config.ts` and before the profile, so it also replaces an inherited value. A `whoami` that fails for another reason is shown as it is, not as a sign-in problem. It keeps the existing "pick an account with CLOUDFLARE_ACCOUNT_ID" behavior and the `confirm("Go on?")` / `confirm("Go back?")` gates unchanged. `goBack` picks the deployment before the current version first had all the traffic (so going back twice works), skipping a split right before it that was its own rollout. `cf d1 time-travel restore` requires `--force` non-interactively; the rollback equivalent, `cf workers deployments create`, makes a 100% deployment on the previous version with the `launch:back` message. Neither command asks a second question after a refusal, because the site, its data or an editor's work could change while it waits: it puts the data back, stops, and names a flag for a new run, which checks everything again. `cf` connects a domain last, so a deploy can fail with the new version online: after a failed deploy `putOnline` puts the data back only when the version from before is still online and every version online was already deployed before the launch. If not, or when it can't tell, it leaves the new data in place and says so. Before it puts the data back, it checks again for editors' work, and keeps it instead of restoring the data over it; when that check fails it restores nothing and names the bookmark. When the restore itself fails, it says so, names the bookmark, and still ends with the error that stopped the deploy. Every restore says the bookmark of the data it replaced. `goBack` undoes its restore with the `previous_bookmark` that the restore returned, so work saved up to that moment is kept, and it doesn't undo when someone may have saved work after the restore. To tell, `putOnline` counts the edits just before it takes the bookmark and writes the count in the version's message (`edits:`); `goBack` compares that with the count after Cloudflare's refusal. When they differ, the count can't be read or an older launch didn't record one, it names the bookmark of the newer version's data. When Cloudflare refuses the older version because a Worker secret changed (error 10220), that flag is `--with-todays-secrets`, which adds `--bypass-deployment-checks`. Without `--force`, `cf deploy` also refuses a Worker last changed through the API or, with conflicting settings, in the dashboard; the flag there is `--replace-settings`, which checks for a split again right before it deploys with `--force`. A split that starts in the seconds between that check and `cf`'s own first look can still be replaced. `goBack` asks one more question only when the restore itself failed: whether to bring back the version alone. The `data-before:`/`code:`/`edits:` message sits on the version that `putOnline`'s deploy makes, and `goBack` reads it from the version list. Content SQL is sent with `cf d1 query --sql:file`; D1's 100 KB limit applies per SQL statement.

`CF_SEND_TELEMETRY=false` replaces `WRANGLER_SEND_METRICS=false`; `CF_QUIET=1` replaces `WRANGLER_HIDE_BANNER=true`.

## Local development

`launch:local` and `launch.test.ts` keep using the installed Wrangler dev server for local emulation because `cf dev` itself delegates to it and `cf d1 query` has no `--local` equivalent (use `cf d1 raw` locally). No owner-facing online command calls Wrangler directly.

## Out of scope

Migrating the separate `tools/web-preview` project, changing the Expo web export, or changing the D1 database schema.
