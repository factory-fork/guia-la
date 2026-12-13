# Code-scanning dismissals

Each dismissal below was settled by senior agreement under D-25 item (d) in the
PR that adds it. An entry records the alert, why the finding cannot be
exploited or is not a real secret, and the evidence. A real secret or a real
vulnerability is never dismissed here.

| Alert | Rule | Location | Dismissal reason | Evidence |
| --- | --- | --- | --- | --- |
| 16 | `js/bad-code-sanitization` | `tools/eslint-rules/package-boundary.test.ts:65` | False positive | The flagged template builds lint fixture source text (`const lazy = () => import(...)`) from a hard-coded list of module names. The text is passed to ESLint as input and is never evaluated or executed. No value comes from outside the test file. |
| 8 | `js/bad-code-sanitization` | `tools/bundle-scan/bundle-rules.test.ts:34` | False positive | `CLEAN_JS` is a hard-coded string that the bundle-scan rules read as text. It is never evaluated. Its inputs are constants in the same file (`FONT_BASE64`, `SHA256`, `UUID`). The secret-shaped values elsewhere in the file are fake by construction: they are joined from fragments by `fake()` so no real secret literal exists in source. |
| 3 | `js/regex-injection` | `tools/a11y-check/a11y-check.mjs:57` | False positive | The regular expression comes from the `--grep` command-line argument of a local developer tool (`pnpm a11y`). Only the person running the command supplies it, on their own machine or in a CI step whose arguments are fixed in the repository. There is no untrusted input path, so a hostile pattern could only slow the caller's own run. |
| 2 | `actions/untrusted-checkout/high` | `.github/workflows/review.yml:122` | False positive | The workflow checks out the pull request head only after the `Check who asked` step confirms that the commenter (or dispatcher) has admin or write access, and it skips pull requests from forks (`head.repo.full_name` must equal the repository). The checkout uses `persist-credentials: false`. The step that holds `CLAUDE_CODE_OAUTH_TOKEN` gets no `GITHUB_TOKEN` and mounts the checkout read-only; no step installs or runs code from the checkout. The checked-out code therefore always comes from a branch in this repository, pushed by someone with write access, who could already change this workflow directly. |
