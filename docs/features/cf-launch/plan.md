# Plan: launch with `cf` instead of Wrangler

## Files that change

- `package.json`: `launch:login` -> `tools/launch/login.ts`; `launch:test|live|back` -> `tools/launch/run-launch.ts`, which strips inherited credentials before loading `launch.ts`. `LAUNCH_PROFILE` defaults to `luandro`.
- `tools/cf-cli/package.json` and `pnpm-lock.yaml`: pin `cf` 1.4.0 in its own workspace importer so CI runs the pinned CLI without changing `tools/web-preview`'s pinned dependency guard or the workspace's `vite@8.3.8` resolution (dependency/lockfile change — cannot auto-merge under D-24 stop list).
- `tools/launch/cf.ts` (new): run `cf` with `CLOUDFLARE_API_TOKEN` removed from the child env, `--profile <profile>` and `CF_SEND_TELEMETRY=false`; disable autoconfig by generating `cloudflare.config.ts`.
- `tools/launch/login.ts` (new): verify the profile exists (`cf auth list`) and is authenticated (`cf auth whoami --json --profile <profile>`), then `cf auth activate <profile> <repoRoot>`; explain how to create/re-authenticate the profile or remove overriding env tokens.
- `tools/launch/worker-config.ts`: add `cfConfig(settings)` and `wranglerBuildConfig(settings)` alongside the local `workerConfig`; expose the generated config directory settings.
- `tools/launch/wrangler.ts`: keep `startWrangler`, `runWrangler`, `writeConfig` for local dev/measurement only (used by `local-site.ts`, `measure.ts`).
- `tools/launch/cloudflare.ts`: replace `RunWrangler` with `RunCf`; translate all online commands; handle `authenticated`, `{deployments}` newest-first, top-level `created_on`, `profile.overridden` refusal, active traffic-split refusal in `putOnline`, targeted traffic-split checks (`current`..`previous`) in `goBack`, and `cf workers deployments create` for rollback.
- `tools/launch/checkout.ts` (new) and `launch.ts`: unique `commitMarker` per launch from a dirty checkout so `checkSite` waits for this deployment's static assets rather than an earlier one with the same `-changed` marker.
- `tools/launch/checkout.test.ts` (new): tests `commitMarker` produces the commit itself for clean checkouts and a unique marker per launch for dirty checkouts.
- `tools/launch/launch.ts`: pass `runCf` into `Tools`.
- `tools/launch/fake-cloudflare.ts`: accept the `cf` request shapes (e.g. `--sql:file` still hits `/query`, `deployments create` hits `POST .../deployments`), preserve `sqlite_sequence` across bookmark restores, and mark deploy source as `cf`.
- `tools/launch/cloudflare.test.ts`: run the real `cf` against the stand-in; red first; new tests for overridden profile refusal, `CLOUDFLARE_ACCOUNT_ID` validation, exact rollback version IDs, active/previous/historical traffic splits, and `sqlite_sequence` restoration.
- `tools/launch/login.test.ts`, `tools/launch/run-launch.test.ts`: stub `cf` and credential-stripping tests.
- `tools/launch/worker-config.test.ts` (new): assert generated `cloudflare.config.ts` and `wrangler.config.ts` contain the right worker name, entrypoint, bindings, assets and build info; red first.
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
- `cf d1 time-travel restore` needs `--force`, and `cf` rollback has no dedicated command; the replacement `cf workers deployments create` must retain the `data-before:`/`code:` message convention used by `launch:back`.
