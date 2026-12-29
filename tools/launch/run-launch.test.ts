// The pnpm launch:* entry point must never inherit an API token that would
// override the owner's cf profile.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { stripTokens } from "./cf";
import { repoRoot } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "run-launch-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("pnpm launch:test|live|back wrapper", () => {
  it("removes every credential that could override a profile", () => {
    const env: Record<string, string> = {
      CLOUDFLARE_API_TOKEN: "t",
      CF_API_TOKEN: "t",
      CLOUDFLARE_API_KEY: "k",
      CF_API_KEY: "k",
      CLOUDFLARE_EMAIL: "e",
      CF_EMAIL: "e",
      CLOUDFLARE_AUTH_PROFILE: "luandro",
    };
    stripTokens(env);
    expect(env).toEqual({ CLOUDFLARE_AUTH_PROFILE: "luandro" });
  });

  it("runs launch.ts with no API token in the environment", () => {
    const done = spawnSync(
      process.execPath,
      [
        "--import",
        "./tools/d1-parity/ts-resolve.mjs",
        "tools/launch/run-launch.ts",
        "live",
      ],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: "inherited-token",
          CF_API_TOKEN: "legacy-token",
        },
        encoding: "utf8",
      },
    );
    expect(done.status).toBe(1);
    expect(done.stdout + done.stderr).toContain("Name the content");
    expect(done.stdout + done.stderr).not.toContain("inherited-token");
  });
});
