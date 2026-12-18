import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

/**
 * Behaviour of scripts/native-e2e/run-flows.sh (Phase 05, task 8) with fake
 * `adb` and `maestro` binaries on PATH: the repeat count is validated before
 * anything runs, a failed iteration is recorded and the loop keeps going, and
 * the exit status is 0 only when every iteration passed.
 */

const scriptPath = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "native-e2e",
  "run-flows.sh",
);

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

interface RunOptions {
  repeat: string;
  /** Make the fake `maestro` exit 1 on this call number (1-based). */
  failOnCall?: number;
  /** APP_ID passed to the script; null leaves it unset. */
  appId?: string | null;
}

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** results.tsv lines, or null when the script wrote none. */
  results: string[] | null;
  /** OUT_DIR the script was pointed at. */
  outDir: string;
  /** One line per adb or maestro call, in order, or null when none ran. */
  calls: string[] | null;
}

function runFlows({
  repeat,
  failOnCall,
  appId = "la.guia.app.preview",
}: RunOptions): RunResult {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-"));
  tempDirs.push(temp);
  const bin = join(temp, "bin");
  mkdirSync(bin);

  // Every call from both binaries lands in one log, in order, so a test can
  // check what ran before what.
  const callsLog = join(temp, "calls");
  writeExecutable(
    join(bin, "adb"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> "${callsLog}"`,
      // No process: pidof exits non-zero when the app is not running.
      'if [ "$1" = "shell" ] && [ "$2" = "pidof" ]; then exit 1; fi',
      "exit 0",
      "",
    ].join("\n"),
  );

  const counter = join(temp, "maestro-calls");
  writeExecutable(
    join(bin, "maestro"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> "${callsLog}"`,
      `counter="${counter}"`,
      "n=0",
      '[ -f "$counter" ] && n=$(cat "$counter")',
      "n=$((n + 1))",
      'echo "$n" > "$counter"',
      failOnCall === undefined
        ? ""
        : `if [ "$n" -eq ${failOnCall} ]; then exit 1; fi`,
      "exit 0",
      "",
    ].join("\n"),
  );

  const outDir = join(temp, "out");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    APK_PATH: join(temp, "app.apk"),
    OUT_DIR: outDir,
    FLOW: join(temp, "smoke.yaml"),
    REPEAT: repeat,
  };
  if (appId !== null) {
    env.APP_ID = appId;
  }
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) delete env[key];
  }

  const result = spawnSync("bash", [scriptPath], {
    env,
    encoding: "utf8",
    timeout: 30_000,
  });

  const resultsPath = join(outDir, "results.tsv");
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    results: existsSync(resultsPath)
      ? readFileSync(resultsPath, "utf8").trimEnd().split("\n")
      : null,
    outDir,
    calls: existsSync(callsLog)
      ? readFileSync(callsLog, "utf8").trimEnd().split("\n")
      : null,
  };
}

function resultColumn(lines: string[]): string[] {
  return lines.slice(1).map((line) => line.split("\t")[1] ?? "");
}

describe("run-flows.sh repeat validation", () => {
  it.each(["0", "21", "abc"])("rejects REPEAT=%s with exit 2", (repeat) => {
    const result = runFlows({ repeat });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("REPEAT");
    // Nothing ran: no adb install, no results file.
    expect(result.results).toBeNull();
  });
});

describe("run-flows.sh iterations", () => {
  it("records a failed iteration and keeps going", () => {
    const result = runFlows({ repeat: "3", failOnCall: 2 });

    expect(result.status).toBe(1);
    const lines = result.results ?? [];
    expect(lines[0]).toBe("run\tresult\tseconds\texit");
    expect(lines).toHaveLength(4);
    expect(resultColumn(lines)).toEqual(["pass", "fail", "pass"]);
    for (const line of lines.slice(1)) {
      expect(line.split("\t")[2]).toMatch(/^\d+$/);
    }
    expect(result.stdout).toContain("2/3");
  });

  it("exits 0 when every iteration passes", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    const lines = result.results ?? [];
    expect(lines).toHaveLength(3);
    expect(resultColumn(lines)).toEqual(["pass", "pass"]);
  });

  it("writes each run's screenshots and logs into the uploaded folder", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    const calls = (result.calls ?? []).filter((call) =>
      call.startsWith("test "),
    );
    expect(calls).toHaveLength(2);
    for (const [index, call] of calls.entries()) {
      const runDir = join(result.outDir, `run-${index + 1}`);
      expect(call).toContain(`--test-output-dir ${runDir}`);
      expect(call).toContain(`--debug-output ${runDir}`);
      expect(call).toContain("--flatten-debug-output");
    }
  });
});

describe("run-flows.sh app state", () => {
  it("clears the app state before every iteration", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    // Ignore the install and the pidof polls: the clear and the Maestro run
    // must alternate, clear first, for every iteration.
    const calls = (result.calls ?? []).filter(
      (call) => !call.startsWith("install ") && !call.includes("pidof"),
    );
    expect(calls).toHaveLength(4);
    for (const index of [0, 2]) {
      expect(calls[index]).toBe("shell pm clear la.guia.app.preview");
    }
    for (const index of [1, 3]) {
      expect(calls[index]).toMatch(/^test /);
    }
  });

  it("requires APP_ID", () => {
    const result = runFlows({ repeat: "1", appId: null });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("APP_ID");
    expect(result.results).toBeNull();
  });
});
