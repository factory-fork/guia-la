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

Alert 2 (`actions/untrusted-checkout/high`, originally
`.github/workflows/review.yml:122`) is pending CodeQL reanalysis. The workflow
requires write or admin access for both the requester and the human PR author.
The same-repository check still applies. A PR author's permissions establish
who opened it. Other writers can update the branch, so the snapshot is still
treated as untrusted.

A credential-separated preparation step fetches the exact base and head SHAs,
generates a diff with external diff and text conversion disabled, and
materializes tracked files for a read-only mount. The fetch credential is
passed through command-scoped Git configuration. RevEngine's pinned Claude
invocation starts in a fresh temporary directory, disables project settings
and built-in tools, and accepts only the explicitly configured loopback MCP
server. That server exposes confined repository reads and has no shell or
network tool. See [the pinned Claude invocation](https://github.com/laude-institute/rev-engine/blob/1d03097bcff5c37d94f000cae6a735e4120657a5/src/claude-code.ts#L86-L99)
and [the pinned read tools](https://github.com/laude-institute/rev-engine/blob/1d03097bcff5c37d94f000cae6a735e4120657a5/src/tools.ts#L133-L178).

The review container retains its default network access for Claude OAuth/API
traffic. Disabling networking would break the review, and an enforceable
destination allowlist would require an egress control outside this workflow's
current Docker setup. PR text, diffs, files, and earlier comments can still
influence the review findings. A defect in the pinned tool isolation or
runtime could also expose the OAuth token. The GitHub-token steps run
separately from the OAuth-token step.
