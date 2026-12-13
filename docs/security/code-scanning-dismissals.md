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

Alert 2 (`actions/untrusted-checkout/high`, `.github/workflows/review.yml:122`)
is not dismissed. A senior review found it may be real: the write-access check
covers the commenter, not the branch author; a read-only mount does not stop
Claude Code from loading the checkout's `.claude/` settings or hooks; and the
step holding `CLAUDE_CODE_OAUTH_TOKEN` reads untrusted pull request content and
has network access. It stays open until `review.yml` is hardened.
