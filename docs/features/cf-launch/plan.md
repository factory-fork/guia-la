# Plan: launch with `cf` instead of Wrangler

## Files that change

- `package.json`: `launch:login` -> `tools/launch/login.ts`; `launch:test|live|back` -> `tools/launch/run-launch.ts`, which strips inherited credentials before loading `launch.ts`. `LAUNCH_PROFILE` defaults to `luandro`.
- `tools/cf-cli/package.json` and `pnpm-lock.yaml`: pin `cf` 1.4.0 in its own workspace importer so CI runs the pinned CLI without changing `tools/web-preview`'s pinned dependency guard or the workspace's `vite@7.3.8` resolution (dependency/lockfile change — cannot auto-merge under D-24 stop list).
- `tools/launch/cf.ts` (new): run `cf` with `CLOUDFLARE_API_TOKEN` removed from the child env, `--profile <profile>` and `CF_SEND_TELEMETRY=false`; disable autoconfig by generating `cloudflare.config.ts`. Only the pinned binary runs: when it is missing, `cfBinary()` fails with the `pnpm install --frozen-lockfile` instruction instead of taking a `cf` from PATH, and a `cf` that cannot start fails as "could not run" with the same instruction.
- `tools/launch/login.ts` (new): verify the profile exists (`cf auth list`) and is authenticated (`cf auth whoami --json --profile <profile>`), then `cf auth activate <profile> <repoRoot>`; explain how to create/re-authenticate the profile or remove overriding env tokens. A missing `cf` prints the install instruction without a stack trace; a `whoami` that prints no JSON shows what `cf` said; a missing profile also says that a `.env` token has to be removed before `cf auth create`, which loads `.env`. A sign-in that `cf` could not verify binds nothing, and a profile chosen with `LAUNCH_PROFILE` has to be named on every launch command.
- `tools/launch/worker-config.ts`: add `cfConfig(settings)` and `wranglerBuildConfig(settings)` alongside the local `workerConfig`; expose the generated config directory settings.
- `tools/launch/wrangler.ts`: keep `startWrangler`, `runWrangler`, `writeConfig` for local dev/measurement only (used by `local-site.ts`, `measure.ts`).
- `tools/launch/cloudflare.ts`: replace `RunWrangler` with `RunCf`; translate all online commands; handle `authenticated`, `{deployments}` newest-first, top-level `created_on`, `profile.overridden` refusal, active traffic-split refusal in `putOnline`, traffic-split checks of the current and the previous deployment in `goBack`, and `cf workers deployments create` for rollback. After `account()` validates an account, every later `cf` child gets its id as `CLOUDFLARE_ACCOUNT_ID`, so none resolves an account on its own. `putOnline` deploys without `--force` first, because `cf` itself then cancels a deploy that would replace a split started after the early check, and the launch puts the data back. It uses `--force` only with `--replace-settings`, and `goBack` goes over changed secrets only with `--with-todays-secrets`; without the flag, both stop, and put the data back unless that could undo an editor's work, the version from before may not be the one online, or a check for either fails. A `whoami` that fails is shown as it is, not as signed out, and one that could not verify the sign-in stops the launch. Migrations run before the restore bookmark is taken (from `main`, #243), so going back keeps the added columns.
- `tools/launch/checkout.ts` (new) and `launch.ts`: unique `commitMarker` per launch from a dirty checkout so `checkSite` waits for this deployment's static assets rather than an earlier one with the same `-changed` marker.
- `tools/launch/checkout.test.ts` (new): tests `commitMarker` produces the commit itself for clean checkouts and a unique marker per launch for dirty checkouts.
- `tools/launch/launch.ts`: pass `runCf` into `Tools`.
- `tools/launch/fake-cloudflare.ts`: accept the `cf` request shapes (e.g. `--sql:file` still hits `/query`, `deployments create` hits `POST .../deployments`), preserve `sqlite_sequence` across bookmark restores, mark deploy source as `cf`, and record every request that changes something with the account it went to (`writes`).
- `tools/launch/cloudflare.test.ts`: run the real `cf` against the stand-in; red first; new tests for overridden profile refusal, `CLOUDFLARE_ACCOUNT_ID` validation, exact rollback version IDs, active/previous/historical traffic splits, and `sqlite_sequence` restoration; `main`'s two tests that a launch with the weather off removes an earlier cron became one that the cron stays and is refused (see the spec); from the PR #255 review, the account on every change, a split that starts after the early check, and a `whoami` that fails for another reason than sign-in.
- `tools/launch/cf.test.ts` (new): only the pinned `cf` runs, and a `cf` that cannot start is reported as "could not run".
- `tools/launch/login.test.ts`, `tools/launch/run-launch.test.ts`: stub `cf` and credential-stripping tests.
- `tools/launch/worker-config.test.ts` (new): assert generated `cloudflare.config.ts` and `wrangler.config.ts` contain the right worker name, entrypoint, bindings, assets, build info, scheduled job and cron; red first.
- `docs/runbooks/launch.md`: document `pnpm launch:login` with the `luandro` profile and `LAUNCH_PROFILE`.

## Order

1. Write the failing tests (`cloudflare.test.ts` switched to `runCf`, new `worker-config.test.ts`) and run them to capture the red output.
2. Implement `cf.ts`, `login.ts`, `worker-config.ts` extensions, and the `cloudflare.ts` translation; make the tests green.
3. Update `package.json` and `docs/runbooks/launch.md`.
4. Run `./scripts/check.sh` (and `pnpm check:ci --only ...` for the affected CI steps).
5. Run `pnpm launch:test` with the `luandro` profile, after the owner's recorded yes for the deploy (approval-list item 11).

## Risks

- `cf` 1.4.0 requires `cloudflare.config.ts` and a declared installed build tool; the generated scratch directory must include `package.json` and a `node_modules` link to the repo's Wrangler install.
- `cf workers deployments list` is newest-first and wrapped in `{deployments}`; getting the order wrong would roll back to the wrong version. The stand-in test must assert the exact version chosen.
- `cf d1` requires database UUIDs, never binding or database names; `databases()` in `cloudflare.ts` already resolves them.
- `CLOUDFLARE_API_TOKEN` and five other credential variables in the owner's shell (or a `.env` file) override `--profile`; `cf.ts`/`run-launch.ts` strip them and `account()` refuses `profile.overridden`, with tests proving both.
- `cf d1 time-travel restore` needs `--force`; `cf deploy` uses it only with `--replace-settings`. Without it, `cf` 1.4.0 itself declines to replace a traffic split that starts after `putOnline`'s check (nobody can answer its prompt), leaves the traffic unchanged, and the launch puts the data back. `cf` rollback has no dedicated command: `cf workers deployments create` makes a 100% deployment on the previous version with the `launch:back` message. The `data-before:`/`code:`/`edits:` message sits on the version that `putOnline`'s deploy makes, and `goBack` reads it from the version list; the rollback deployment does not carry it.
