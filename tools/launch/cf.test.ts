// How the launch commands find `cf`: only the one pinned in tools/cf-cli.
// Another `cf` on PATH may be another version than the one these commands
// were tested with, so it never stands in for the pinned one.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { cfBinary, runCf } from "./cf";
import { repoRoot } from "./worker-config";

// A checkout that ran `pnpm install` has the pinned cf. Hide it from cf.ts
// when a test asks, without touching node_modules.
const hidden = vi.hoisted(() => ({ path: "" }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    existsSync: (path: Parameters<typeof actual.existsSync>[0]) =>
      String(path) !== hidden.path && actual.existsSync(path),
  };
});

const scratch = mkdtempSync(join(tmpdir(), "launch-cf-"));
const bin = join(scratch, "bin");
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the cf binary", () => {
  it("says a cf that cannot start could not run, and how to install it", async () => {
    vi.stubEnv("LAUNCH_CF_BIN", join(scratch, "no-such-cf"));
    try {
      await expect(runCf(["auth", "whoami", "--json"])).rejects.toThrow(
        /could not run[\s\S]*pnpm install --frozen-lockfile/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses a cf from PATH when the pinned one is missing", () => {
    // Whatever `cf` this machine has installed.
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "cf"), "#!/usr/bin/env bash\necho cf\n", {
      mode: 0o755,
    });
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    vi.stubEnv("LAUNCH_CF_BIN", "");
    hidden.path = join(repoRoot, "tools/cf-cli/node_modules/.bin/cf");
    try {
      expect(() => cfBinary()).toThrow("pnpm install --frozen-lockfile");
    } finally {
      hidden.path = "";
      vi.unstubAllEnvs();
    }
  });
});
