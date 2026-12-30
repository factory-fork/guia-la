import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

// scripts/install-test-engines.sh installs the two local test engines that
// AGENTS.md names, at the versions this repository pins. These tests never
// touch the network: they run the script's --help and --dry-run, and they tie
// the script's pins to the runbook so the two cannot drift apart. A real
// install is a run to quote in a pull request, not a unit test.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts", "install-test-engines.sh");
const runbookPath = join(root, "docs", "runbooks", "local-test-engines.md");

// The installer plans an engine where that engine can run and refuses it
// with exit 3 everywhere else, so these tests run on every machine and
// assert the outcome that machine must produce. No test is skipped.
const linuxX64 = process.platform === "linux" && process.arch === "x64";
const appleSilicon = process.platform === "darwin" && process.arch === "arm64";
const avx2 =
  process.platform !== "linux" ||
  !existsSync("/proc/cpuinfo") ||
  readFileSync("/proc/cpuinfo", "utf8").includes(" avx2 ");
const bloodBrowserHere = (linuxX64 && avx2) || appleSilicon;

function run(args: string[]) {
  return spawnSync("bash", [script, ...args], {
    encoding: "utf8",
    timeout: 20_000,
  });
}

function entries(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}

describe("scripts/install-test-engines.sh", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function scratch(): string {
    const dir = mkdtempSync(join(tmpdir(), "install-test-engines-"));
    dirs.push(dir);
    return dir;
  }

  it("--help prints the usage and exits 0", () => {
    const result = run(["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("scripts/install-test-engines.sh");
    expect(result.stdout).toContain("--dry-run");
    expect(result.stdout).toContain("--prefix");
  });

  it("an unknown option or engine is a usage error", () => {
    for (const args of [["--nope"], ["--only", "nope"], ["--only"]]) {
      const result = run(args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("install-test-engines:");
    }
  });

  it("--dry-run plans blood-browser where it runs, refuses it elsewhere", () => {
    const prefix = scratch();
    const result = run([
      "--dry-run",
      "--only",
      "blood-browser",
      "--prefix",
      prefix,
    ]);
    expect(entries(prefix)).toEqual([]);
    if (bloodBrowserHere) {
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("blood-browser 0.1.12");
      expect(result.stdout).toContain(
        "https://github.com/context-dot-dev/blood-browser/releases/download/v0.1.12/blood-browser-",
      );
    } else {
      expect(result.status).toBe(3);
      expect(result.stderr).toContain("blood-browser: not installed");
    }
  });

  it("--dry-run plans Tinydroid where it runs, refuses it elsewhere", () => {
    const prefix = scratch();
    const result = run([
      "--dry-run",
      "--only",
      "tinydroid",
      "--prefix",
      prefix,
    ]);
    expect(entries(prefix)).toEqual([]);
    if (linuxX64) {
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Tinydroid 0.11.4");
      expect(result.stdout).toContain(
        "https://github.com/zhinea/tinydroid/releases/download/v0.11.4/tinydroid-v0.11.4-linux-x86_64.tar.xz",
      );
    } else {
      expect(result.status).toBe(3);
      expect(result.stderr).toContain("Tinydroid: not installed");
    }
  });

  it("the script's pins are the runbook's pins", () => {
    const text = readFileSync(script, "utf8");
    const runbook = readFileSync(runbookPath, "utf8");
    for (const name of ["BLOOD_BROWSER_VERSION", "TINYDROID_VERSION"]) {
      const match = text.match(
        new RegExp(`^${name}=([0-9]+\\.[0-9]+\\.[0-9]+)$`, "m"),
      );
      expect(match, name).not.toBeNull();
      expect(runbook).toContain(`v${match![1]}`);
    }
    const hashes = [...text.matchAll(/^[A-Z0-9_]*SHA256=([0-9a-f]+)$/gm)];
    expect(hashes.length).toBeGreaterThanOrEqual(3);
    for (const hash of hashes) expect(hash[1]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the runbook sends the reader to the script", () => {
    expect(readFileSync(runbookPath, "utf8")).toContain(
      "scripts/install-test-engines.sh",
    );
  });
});
