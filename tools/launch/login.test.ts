// What pnpm launch:login does: bind the owner's cf profile without letting an
// inherited API token override it. Uses a stand-in `cf` on PATH.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { repoRoot } from "./worker-config";

const scratch = mkdtempSync(join(tmpdir(), "launch-login-"));
const log = join(scratch, "cf.log");
const bin = join(scratch, "bin");
// Hides the pinned cf from cf.ts in a child process: existsSync answers no
// for that one path. The named exports of a builtin follow its CommonJS
// exports only after syncBuiltinESMExports().
const hidePinned = join(scratch, "hide-pinned-cf.mjs");
writeFileSync(
  hidePinned,
  [
    'import fs from "node:fs";',
    'import { syncBuiltinESMExports } from "node:module";',
    "const exists = fs.existsSync;",
    "fs.existsSync = (path) =>",
    '  String(path).endsWith("node_modules/.bin/cf") ? false : exists(path);',
    "syncBuiltinESMExports();",
    "",
  ].join("\n"),
);
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A stand-in `cf` on PATH: `auth list` answers `profiles`, `auth whoami` prints `whoami` and, when given, `whoamiStderr`. */
function stubCf(
  profiles: string,
  whoami = '{"authenticated":true,"tokenValid":true,"accounts":[{"id":"a","name":"Rehearsal"}]}',
  whoamiStderr = "",
) {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "cf"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> "${log}"`,
      `printf 'env:%s|%s|%s\\n' "$CLOUDFLARE_API_TOKEN" "$CF_API_TOKEN" "$CLOUDFLARE_AUTH_PROFILE" >> "${log}"`,
      `if [ "$1" = "auth" ] && [ "$2" = "list" ]; then cat <<'JSON'`,
      profiles,
      "JSON",
      "fi",
      `if [ "$1" = "auth" ] && [ "$2" = "whoami" ]; then`,
      ...(whoamiStderr === "" ? [] : [`printf '%s\\n' "${whoamiStderr}" >&2`]),
      "cat <<'JSON'",
      whoami,
      "JSON",
      "fi",
      "exit 0",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  chmodSync(join(bin, "cf"), 0o755);
}

/** Runs pnpm launch:login, with `preload` loaded first when given. */
function login(extraEnv: Record<string, string> = {}, preload?: string) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "./tools/d1-parity/ts-resolve.mjs",
      ...(preload === undefined ? [] : ["--import", preload]),
      "tools/launch/login.ts",
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        LAUNCH_CF_BIN: join(bin, "cf"),
        CLOUDFLARE_API_TOKEN: "inherited-token",
        CF_API_TOKEN: "legacy-token",
        LAUNCH_PROFILE: "test-launch",
        ...extraEnv,
      },
      encoding: "utf8",
    },
  );
}

describe("pnpm launch:login", () => {
  it("activates the profile with any inherited API token stripped", () => {
    writeFileSync(log, "");
    stubCf('[{"name":"test-launch","boundDirectories":[]}]');
    const done = login();
    expect(done.status, done.stderr).toBe(0);
    const lines = readFileSync(log, "utf8").trim().split("\n");
    expect(lines).toContain("auth list");
    expect(lines).toContain("env:||test-launch");
    expect(lines.some((l) => l.startsWith("auth activate test-launch "))).toBe(
      true,
    );
    expect(done.stdout + done.stderr).not.toContain("inherited-token");
  });

  it("explains how to create a missing profile and activates nothing", () => {
    writeFileSync(log, "");
    stubCf('[{"name":"other","boundDirectories":[]}]');
    const done = login();
    expect(done.status).toBe(1);
    expect(done.stdout + done.stderr).toContain("cf auth create test-launch");
    expect(readFileSync(log, "utf8")).not.toContain("auth activate");
  });

  it("explains how to install cf when the binary is missing", () => {
    const done = login({ LAUNCH_CF_BIN: join(scratch, "missing-cf") });
    expect(done.status).toBe(1);
    expect(done.stdout + done.stderr).toContain(
      "pnpm install --frozen-lockfile",
    );
    expect(done.stdout + done.stderr).not.toContain("undefined");
  });

  it("fails with reauthentication guidance when the profile is signed out or expired", () => {
    writeFileSync(log, "");
    stubCf(
      '[{"name":"test-launch","boundDirectories":[]}]',
      '{"authenticated":false,"tokenValid":false,"profile":{"name":"test-launch"}}',
    );
    const done = login();
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("cf auth create test-launch");
    expect(output).not.toContain("now uses the cf profile");
  });

  it("fails when an env or .env token overrides the profile during login", () => {
    writeFileSync(log, "");
    stubCf(
      '[{"name":"test-launch","boundDirectories":[]}]',
      '{"authenticated":true,"tokenValid":true,"profile":{"name":"test-launch","overridden":true}}',
    );
    const done = login();
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("CLOUDFLARE_API_TOKEN");
    expect(output).not.toContain("now uses the cf profile");
  });

  it("explains how to install cf when the pinned one is missing, with no stack trace", () => {
    // Another cf is on PATH here: it must not stand in for the pinned one.
    stubCf('[{"name":"test-launch","boundDirectories":[]}]');
    const done = login({ LAUNCH_CF_BIN: "" }, hidePinned);
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("pnpm install --frozen-lockfile");
    expect(output).not.toContain("now uses the cf profile");
    expect(output).not.toMatch(/^\s+at /m);
  });

  it("shows what cf said when whoami prints no JSON", () => {
    writeFileSync(log, "");
    stubCf(
      '[{"name":"test-launch","boundDirectories":[]}]',
      "",
      "Error: getaddrinfo ENOTFOUND api.cloudflare.com",
    );
    const done = login();
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("getaddrinfo ENOTFOUND api.cloudflare.com");
    expect(output).not.toContain("now uses the cf profile");
  });

  it("activates nothing when cf could not verify the sign-in", () => {
    writeFileSync(log, "");
    // What cf 1.4.0 prints, with exit code 0, when Cloudflare can't be reached.
    stubCf(
      '[{"name":"test-launch","boundDirectories":[]}]',
      '{"authenticated":true,"tokenValid":null,"accounts":[],"profile":{"name":"test-launch"}}',
    );
    const done = login();
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("could not verify");
    expect(output).not.toContain("signed out");
    expect(readFileSync(log, "utf8")).not.toContain("auth activate");
  });

  it("says that another profile has to be named on every launch command", () => {
    writeFileSync(log, "");
    stubCf('[{"name":"test-launch","boundDirectories":[]}]');
    const done = login();
    expect(done.status, done.stderr).toBe(0);
    expect(done.stdout).toContain(
      "LAUNCH_PROFILE=test-launch pnpm launch:test",
    );
  });

  it("says a token in a .env file has to go before creating a missing profile", () => {
    writeFileSync(log, "");
    stubCf('[{"name":"other","boundDirectories":[]}]');
    const done = login();
    expect(done.status).toBe(1);
    const output = done.stdout + done.stderr;
    expect(output).toContain("cf auth create test-launch");
    expect(output).toContain(".env");
    expect(readFileSync(log, "utf8")).not.toContain("auth activate");
  });
});
