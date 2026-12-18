# Red/green demonstrations (Phase 05, PR 05-9)

Each demonstration plants a deliberate failure, shows the gate step failing, reverts the plant, and shows the gate passing. Run 2026-12-02 in worktree `.worktrees/red-green-demo` (branch off main, nothing committed). Output is trimmed to the decisive lines. No secret value appears anywhere here: the canary is a fake, AWS-shaped string and every excerpt is redacted.

Status: complete. Four planted-failure demonstrations (sections 1 to 4), the local gitleaks preview (2b), the CI gitleaks demo (2c) and the TDD pair (section 5).

## 1. Type error -> `pnpm typecheck`

Command: `pnpm typecheck`

Change: in `apps/app/src/lib/html-lang.ts` line 13, `: "en"` became `: 42` (return type is `Locale`).

Red (exit 1, fails in the `apps/app typecheck` step):

```text
$ pnpm -r typecheck
apps/app typecheck: src/lib/html-lang.ts(13,50): error TS2322: Type '42' is not assignable to type '"en" | "pt-BR" | "es" | "fr" | "nl" | "de"'.
apps/app typecheck: Failed
ELIFECYCLE Command failed with exit code 1.
```

Revert: `git checkout -- apps/app/src/lib/html-lang.ts`.

Green:

```text
$ pnpm -r typecheck
apps/app typecheck: Done
apps/storybook typecheck: Done
packages/testing typecheck: Done
```

## 2. Canary -> `pnpm bundle:scan`

Command: `pnpm export:web && pnpm bundle:scan`

Change: created `apps/app/public/canary-demo.js` holding a fake AWS-access-key-shaped string (`AKIA` + 16 upper-case characters, assembled at run time, not a real key). `public/` is source that Expo copies into `apps/app/dist`; `dist/` itself is write-guarded by a repo hook, so the plant went in through the source path. Re-exported, then scanned.

Red (exit 1; names file, line, column and rule, never the value):

```text
$ node tools/bundle-scan/bundle-scan.mjs
canary-demo.js:1:18 aws-access-key
bundle-scan: FAIL — 1 finding(s) across 63 text file(s), 0 forbidden file(s), 20 binary file(s) skipped
```

Revert: deleted `apps/app/public/canary-demo.js`, re-exported.

Green:

```text
bundle-scan: OK — 0 findings across 62 file(s), 20 binary file(s) skipped
```

### 2b. gitleaks, local preview only

CI wiring for gitleaks is task 05-7, PR #54, and is **unmerged**. This is a local run of the same binary (gitleaks 8.30.1, `/usr/local/bin/gitleaks`) on a throwaway git repository under the session scratchpad, not on this repo, so it previews the CI step and does not prove it.

Command: `gitleaks dir . --redact --no-banner --no-color -v`

Change: `src/config.js` with `const cfg = { awsKey: "<fake AKIA-shaped canary>" };`.

Red (exit 1):

```text
Finding:     REDACTED
Secret:      REDACTED
RuleID:      aws-access-token
Entropy:     4.121928
File:        src/config.js
Line:        1
WRN leaks found: 1
```

Revert: the line became `process.env.AWS_KEY`. Green (exit 0):

```text
INF scanned ~45 bytes (45 bytes) in 6.94ms
INF no leaks found
```

### 2c. gitleaks in CI (the Fast gate's `gitleaks` job)

Run 2026-12-17 on a throwaway branch with a draft PR (#121, closed; the branch is deleted). The branch was built through the GitHub contents API, so no local hook was bypassed. The canary is `AKIA` plus `GUIALACANARYDEMO`: AWS-shaped so the `aws-access-token` rule matches, readable as synthetic, not issued by AWS. The value stayed in the throwaway branch; it never reached main (`git log origin/main -S<canary>` is empty), and the log is redacted.

Base `71fb828`. Job `Secret scan (gitleaks)`, step `Scan (PR range on pull requests, full history on push)`.

Red, head `6ec0e55` (adds `canary-demo-throwaway.js`), [run 50187707255](https://github.com/luandro/guia-la/actions/runs/50187707255): the Guard step passed and the Scan step failed.

```text
Scanning PR range 71fb828412f611f58a5e26e099d30a167b7b4352..6ec0e5529342dadddf586e622418f9cf18e036d0 (with merge diffs)
Finding:     const canary = "REDACTED";
Secret:      REDACTED
RuleID:      aws-access-token
File:        canary-demo-throwaway.js
Line:        2
Commit:      6ec0e5529342dadddf586e622418f9cf18e036d0
Fingerprint: 6ec0e5529342dadddf586e622418f9cf18e036d0:canary-demo-throwaway.js:aws-access-token:2
WRN leaks found: 1
##[error]Process completed with exit code 1.
```

Revert is not enough: head `dd69d74` deleted the file, and [run 50188613653](https://github.com/luandro/guia-la/actions/runs/50188613653) still failed with the same finding, now at commit `6ec0e55`. The PR scan reads every commit of `base..head`, so a later revert commit does not clear the history. That is the gate working as designed. The only green path is to remove the commit that added the canary (here a force-push of the throwaway branch) or to never push it.

Green: the throwaway branch was reset to base plus one harmless text file (head `b33bedd`), so the range holds one commit with a real diff and no canary. [Run 50189902309](https://github.com/luandro/guia-la/actions/runs/50189902309), job conclusion `success`:

```text
Scanning PR range 71fb828412f611f58a5e26e099d30a167b7b4352..b33bedd9c170a96b311583e0ea48e04828a8e907 (with merge diffs)
INF 1 commits scanned.
INF no leaks found
```

(An intermediate head `6c3e9ce` with an empty diff also passed, but it logged `0 commits scanned`, so it proves nothing; `b33bedd` is the green evidence.)

Cleanup: PR #121 closed, branch deleted (`git ls-remote origin p05-9-canary-throwaway` is empty).

## 3. OG/hreflang regression -> `pnpm s1`

Command: `pnpm s1` (`pnpm export:web && ./scripts/s1-assert.sh cotijuba`, static export, no preview).

Change: in `apps/app/src/lib/metadata.ts` `languageAlternates`, the loop became `for (const locale of LOCALES.filter((l) => l !== "es"))`, so the `es` hreflang alternate is dropped from every page that calls `languageAlternates` (home, locale lists and place details; the not-found route has no alternates). The `languageAlternates` unit test also requires `es` ([metadata.test.ts:46](../../apps/app/src/lib/metadata.test.ts#L46)). The quoted `pnpm s1` run shows the static export completed and its raw-HTML assertion rejected the missing `es` alternate; it does not run the unit test or typecheck.

Red (exit 1):

```text
Exported: dist
s1-assert: FAIL — apps/app/dist/index.html: no hreflang for es
```

Revert: `git checkout -- apps/app/src/lib/metadata.ts`.

Green:

```text
s1-cluster: OK — 49 journey pages (og form + og:image, hreflang cluster + reciprocity, per-locale <html lang>, full list links, exactly one h1 per page)
s1-assert: OK — 49 journey pages checked against packages/fixtures/cotijuba/places.json (title, og:title, og:description, og:locale, 6 hreflang each); 53 HTML files total in apps/app/dist
```

## 4. Broken error state -> E2E

Local run on 2026-12-11 at `ef7869f`, using Node 24.13.0. CI's E2E job exports the web app before running Playwright; the same commands were run locally: `pnpm export:web && pnpm e2e`.

Change: in `apps/app/src/components/not-found-view.tsx`, the heading rendered `notFound.description` instead of `notFound.title`.

Red (exit 1; excerpt):

```text
$ playwright test -c playwright.e2e.config.ts
Running 12 tests using 1 worker
  ✘   9 [chromium] › apps/app/e2e/journeys.spec.ts:67:1 › unknown route shows the branded not-found with a way out (5.4s)
    Error: expect(locator).toBeVisible() failed
    Locator: getByRole('heading', { name: 'Page not found', level: 1 })
    Expected: visible
    Timeout: 5000ms
    Error: element(s) not found
      71 |   await expect(
      72 |     page.getByRole("heading", { level: 1, name: copy.notFound.title }),
    > 73 |   ).toBeVisible();
         |     ^
  1 failed
  11 passed (24.4s)
[ELIFECYCLE] Command failed with exit code 1.
```

Revert: restored the original file and checked `git diff -- apps/app/src/components/not-found-view.tsx` produced no output. Re-exported and reran the same command.

Green (exit 0; excerpt):

```text
$ playwright test -c playwright.e2e.config.ts
Running 12 tests using 1 worker
  ✓   9 [chromium] › apps/app/e2e/journeys.spec.ts:67:1 › unknown route shows the branded not-found with a way out (519ms)
  12 passed (18.7s)
```

## 5. TDD pair (D-15)

Both pairs are already merged to main. For each: the failing test commit came first, the fix commit does not touch the test file, and red and green were reproduced locally on 2026-12-17 in a detached temporary worktree (git env vars unset, `node_modules` symlinked from the main checkout) at the two commits.

### 5a. Behavior change: place rows fill the list width (PR #112)

| Step | Commit | Touches |
| --- | --- | --- |
| Failing test first | `dad7c72` Add a failing test for place rows narrower than the list | `apps/app/e2e/journeys.spec.ts` (+18) |
| Change | `3a03ba0` Make place rows fill the list width | `apps/app/src/app/[locale]/places/index.tsx` (+2) |

`git diff dad7c72 3a03ba0 -- apps/app/e2e/journeys.spec.ts` is empty: the change did not edit the test. Commands: export the web app (`expo export -p web` with the same env as `pnpm export:web`), then `playwright test -c playwright.e2e.config.ts -g "place rows fill"`.

Red at `dad7c72` (exit 1; fails on the width assertion, the rows are narrower than the list):

```text
    > 70 |       expect(Math.abs(width - listWidth), place.slug).toBeLessThanOrEqual(1);
  1 failed
    [chromium] › apps/app/e2e/journeys.spec.ts:57:1 › place rows fill the list width, so dividers and tap areas line up
```

Green at `3a03ba0`:

```text
  ✓  1 [chromium] › apps/app/e2e/journeys.spec.ts:57:1 › place rows fill the list width, so dividers and tap areas line up (1.0s)
  1 passed (3.0s)
```

### 5b. Bug fix: nested svg ended an svg stylesheet early (PR #53)

| Step | Commit | Touches |
| --- | --- | --- |
| Failing test first | `3ebad26` Add a failing test for a nested svg inside an svg stylesheet | `tools/no-credential-check/no-credential-rules.end-tags.test.ts` (+9) |
| Fix | `ca4182f` End an svg stylesheet only at the end tag of its own svg | `tools/no-credential-check/no-credential-rules.mjs` (+7 -2) |

`ca4182f` is the direct child of `3ebad26`, and `git diff 3ebad26 ca4182f -- <test file>` is empty. The bug: the inner `</svg>` ended blanking early, so stylesheet text was reported as a visible login prompt. Command: `vitest run tools/no-credential-check/no-credential-rules.end-tags.test.ts`.

Red at `3ebad26` (fails for the stated reason: a second, false finding):

```text
FAIL  |tools| ... > a nested svg inside an svg stylesheet > ends blanking only at the end tag of the outer svg
AssertionError: expected [ 'login-prompt', 'login-prompt' ] to deeply equal [ 'login-prompt' ]
 Test Files  1 failed (1)
      Tests  1 failed | 69 passed (70)
```

Green at `ca4182f`:

```text
 Test Files  1 passed (1)
      Tests  70 passed (70)
```
