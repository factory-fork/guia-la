import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Issue #148: a run that skipped the workspace checks must not end with the
// same line as a full run, so a docs-only pass cannot be read as a code pass.
// CHECK_DOCS_ONLY=1 takes the skip branch without recursing into pnpm check.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("scripts/check.sh", () => {
  it("marks a skipped workspace run on its last line", () => {
    const run = spawnSync("bash", ["scripts/check.sh"], {
      cwd: root,
      env: { ...process.env, CHECK_DOCS_ONLY: "1" },
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
    const lines = run.stdout.trimEnd().split("\n");
    expect(lines.at(-1)).toBe(
      "check: OK (docs only; workspace checks skipped)",
    );
    expect(lines).not.toContain("check: OK");
  }, 60_000);
});
