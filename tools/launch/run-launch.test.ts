// The pnpm launch:* entry point must never inherit an API token that would
// override the owner's cf profile.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { credentialVars, stripTokens } from "./cf";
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

  it("strips all six credential variables before launch.ts runs", () => {
    const spy = join(scratch, "env-spy.mjs");
    writeFileSync(
      spy,
      [
        'import { registerHooks } from "node:module";',
        `const keys = ${JSON.stringify(credentialVars)};`,
        "registerHooks({",
        "  load(url, context, nextLoad) {",
        '    if (url.endsWith("/tools/launch/launch.ts")) {',
        "      const leaked = keys.filter((k) => k in process.env);",
        '      process.stderr.write("SPY_LEAKED:" + JSON.stringify(leaked) + "\\n");',
        "    }",
        "    return nextLoad(url, context);",
        "  },",
        "});",
        "",
      ].join("\n"),
    );
    const done = spawnSync(
      process.execPath,
      [
        "--import",
        "./tools/d1-parity/ts-resolve.mjs",
        "--import",
        spy,
        "tools/launch/run-launch.ts",
        "live",
      ],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: "inherited-token",
          CF_API_TOKEN: "legacy-token",
          CLOUDFLARE_API_KEY: "legacy-key",
          CF_API_KEY: "legacy-cf-key",
          CLOUDFLARE_EMAIL: "owner@example.org",
          CF_EMAIL: "cf@example.org",
        },
        encoding: "utf8",
      },
    );
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("SPY_LEAKED:[]");
  });

  it("knows the flags that a stopped command names", () => {
    const done = spawnSync(
      process.execPath,
      [
        "--import",
        "./tools/d1-parity/ts-resolve.mjs",
        "tools/launch/run-launch.ts",
        "back",
        "nowhere",
        "--with-todays-secrets",
        "--replace-settings",
      ],
      { cwd: repoRoot, env: process.env, encoding: "utf8" },
    );
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("Use: pnpm launch:test");
  });

  it("reports missing content for launch:live", () => {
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
