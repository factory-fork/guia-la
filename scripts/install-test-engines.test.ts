import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

// scripts/install-test-engines.sh installs the two local test engines that
// AGENTS.md names, at the versions this repository pins. These tests never
// touch the network and run the same on every machine: each one puts
// stand-ins for uname, sw_vers, ldd, systemd-detect-virt and curl first on
// PATH and points PROC_CPUINFO at a fixture, so both the plan and every
// refusal are exercised here. A real install is a run to quote in a pull
// request, not a unit test.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts", "install-test-engines.sh");
const runbookPath = join(root, "docs", "runbooks", "local-test-engines.md");
const agentsPath = join(root, "AGENTS.md");

type Machine = {
  os: string;
  arch: string;
  glibc: string;
  /** What systemd-detect-virt prints: none on a real computer. */
  virt: string;
  flags: string[];
  /** sw_vers -productVersion, on a Mac. */
  macos?: string;
  /** curl writes this instead of downloading. */
  curlWrites?: string;
};

const LINUX_X64: Machine = {
  os: "Linux",
  arch: "x86_64",
  glibc: "2.39",
  virt: "none",
  flags: ["mmx", "avx2"],
};
const LINUX_ARM64: Machine = {
  os: "Linux",
  arch: "aarch64",
  glibc: "2.39",
  virt: "none",
  flags: ["asimd", "asimddp"],
};
const APPLE_SILICON: Machine = {
  os: "Darwin",
  arch: "arm64",
  glibc: "",
  virt: "none",
  flags: [],
  macos: "15.1",
};

function scriptFile(name: string, body: string) {
  writeFileSync(name, body);
  chmodSync(name, 0o755);
}

/** A stand-in directory for PATH and the cpuinfo fixture. */
function standIns(dir: string, machine: Machine) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  scriptFile(
    join(bin, "uname"),
    `#!/bin/sh\ncase "$1" in\n  -s) echo ${machine.os} ;;\n  -m) echo ${machine.arch} ;;\nesac\n`,
  );
  scriptFile(
    join(bin, "ldd"),
    `#!/bin/sh\necho 'ldd (GNU libc) ${machine.glibc}'\n`,
  );
  scriptFile(
    join(bin, "systemd-detect-virt"),
    `#!/bin/sh\necho ${machine.virt}\n[ '${machine.virt}' = none ] && exit 1\nexit 0\n`,
  );
  if (machine.macos !== undefined) {
    scriptFile(join(bin, "sw_vers"), `#!/bin/sh\necho ${machine.macos}\n`);
  }
  if (machine.curlWrites !== undefined) {
    scriptFile(
      join(bin, "curl"),
      `#!/bin/sh\nwhile [ "$#" -gt 0 ]; do\n  if [ "$1" = -o ]; then printf '%s' '${machine.curlWrites}' > "$2"; fi\n  shift\ndone\n`,
    );
  }
  const cpuinfo = join(dir, "cpuinfo");
  writeFileSync(
    cpuinfo,
    machine.flags.map((flag) => `flags\t: ${flag}\n`).join(""),
  );
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  if (machine.os === "Linux") env.PROC_CPUINFO = cpuinfo;
  return env;
}

function pin(name: string): string {
  const match = readFileSync(script, "utf8").match(
    new RegExp(`^${name}=([^\n]+)$`, "m"),
  );
  expect(match, name).not.toBeNull();
  return match![1].trim();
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

  function run(args: string[], machine: Machine = LINUX_X64) {
    const home = scratch();
    const env = standIns(scratch(), machine);
    return {
      home,
      ...spawnSync("bash", [script, ...args], {
        encoding: "utf8",
        env: { ...env, HOME: home },
        timeout: 30_000,
      }),
    };
  }

  function plan(machine: Machine, args: string[] = []) {
    const prefix = scratch();
    const result = run(["--dry-run", "--prefix", prefix, ...args], machine);
    expect(existsSync(prefix) ? readdirSync(prefix) : []).toEqual([]);
    return { ...result, prefix };
  }

  function refuse(machine: Machine, args: string[], reason: string) {
    const result = plan(machine, args);
    expect(result.status).toBe(3);
    expect(result.stderr).toContain(reason);
    return result;
  }

  it("--help prints the usage and exits 0", () => {
    const result = run(["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("scripts/install-test-engines.sh");
    expect(result.stdout).toContain("--dry-run");
    expect(result.stdout).toContain("--prefix");
  });

  it("an unknown option or engine, or an empty value, is a usage error", () => {
    for (const args of [
      ["--nope"],
      ["--only", "nope"],
      ["--only"],
      ["--only", ""],
      ["--prefix"],
      ["--prefix", ""],
    ]) {
      const result = run(args);
      expect(result.status, args.join(" ")).toBe(2);
      expect(result.stderr).toContain("install-test-engines:");
    }
  });

  it("a Linux x86-64 computer with AVX2 plans both engines and writes nothing", () => {
    const result = plan(LINUX_X64);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `blood-browser ${pin("BLOOD_BROWSER_VERSION")}: from`,
    );
    expect(result.stdout).toContain(
      "https://github.com/context-dot-dev/blood-browser/releases/download/",
    );
    expect(result.stdout).toContain("blood-browser-linux-x64.gz");
    expect(result.stdout).toContain(
      `would check: SHA-256 ${pin("BLOOD_BROWSER_LINUX_X64_SHA256")}`,
    );
    expect(result.stdout).toContain(
      `Tinydroid ${pin("TINYDROID_VERSION")}: from`,
    );
    expect(result.stdout).toContain(
      "https://github.com/zhinea/tinydroid/releases/download/",
    );
    expect(result.stdout).toContain("tinydroid-v0.11.4-linux-x86_64.tar.xz");
    expect(result.stdout).toContain(
      `would check: SHA-256 ${pin("TINYDROID_LINUX_X64_SHA256")}`,
    );
  });

  it("Linux arm64 with the dot-product instructions plans the arm64 blood-browser and refuses Tinydroid", () => {
    const result = plan(LINUX_ARM64);
    expect(result.status).toBe(3);
    expect(result.stdout).toContain("blood-browser-linux-arm64.gz");
    expect(result.stdout).toContain(
      `would check: SHA-256 ${pin("BLOOD_BROWSER_LINUX_ARM64_SHA256")}`,
    );
    expect(result.stderr).toContain("Tinydroid: not installed");
  });

  it("a processor without AVX2 is refused on x86-64, and one without dot-product on arm64", () => {
    refuse(
      { ...LINUX_X64, flags: ["mmx"] },
      ["--only", "blood-browser"],
      "no AVX2",
    );
    refuse(
      { ...LINUX_ARM64, flags: ["asimd"] },
      ["--only", "blood-browser"],
      "dot-product",
    );
  });

  it("a machine that cannot say whether its processor has the instructions is refused", () => {
    const result = run(
      ["--dry-run", "--only", "blood-browser", "--prefix", scratch()],
      { ...LINUX_X64, flags: [] },
    );
    expect(result.status).toBe(3);
    expect(result.stderr).toContain("no AVX2");
  });

  it("glibc below an engine's minimum refuses that engine", () => {
    const result = plan({ ...LINUX_X64, glibc: "2.31" });
    expect(result.status).toBe(3);
    expect(result.stdout).toContain(
      `blood-browser ${pin("BLOOD_BROWSER_VERSION")}: from`,
    );
    expect(result.stderr).toContain("Tinydroid: not installed");
    expect(result.stderr).toContain("glibc 2.35");
    refuse(
      { ...LINUX_X64, glibc: "2.17" },
      ["--only", "blood-browser"],
      "glibc 2.28",
    );
  });

  it("macOS 15 on Apple silicon plans the macOS blood-browser and refuses Tinydroid", () => {
    const both = plan(APPLE_SILICON);
    expect(both.status).toBe(3);
    expect(both.stdout).toContain("blood-browser-macos-arm64.gz");
    expect(both.stdout).toContain(
      `would check: SHA-256 ${pin("BLOOD_BROWSER_MACOS_ARM64_SHA256")}`,
    );
    expect(both.stderr).toContain("Tinydroid: not installed");
    const one = plan(APPLE_SILICON, ["--only", "blood-browser"]);
    expect(one.stderr).toBe("");
    expect(one.status).toBe(0);
  });

  it("macOS 14, and an Intel Mac, are refused", () => {
    refuse(
      { ...APPLE_SILICON, macos: "14.6" },
      ["--only", "blood-browser"],
      "macOS 15",
    );
    refuse(
      { ...APPLE_SILICON, arch: "x86_64" },
      ["--only", "blood-browser"],
      "Apple silicon",
    );
  });

  it("a VM or a container gets blood-browser and is refused Tinydroid", () => {
    for (const virt of ["kvm", "docker", "lxc"]) {
      refuse({ ...LINUX_X64, virt }, [], "VM or a container");
      const one = plan({ ...LINUX_X64, virt }, ["--only", "blood-browser"]);
      expect(one.status, virt).toBe(0);
    }
  });

  it("a machine whose systemd-detect-virt gives no answer is refused Tinydroid", () => {
    refuse({ ...LINUX_X64, virt: "" }, ["--only", "tinydroid"], "cannot tell");
  });

  it("a download that does not match its SHA-256 is never installed", () => {
    const prefix = scratch();
    const result = run(["--only", "blood-browser", "--prefix", prefix], {
      ...LINUX_X64,
      curlWrites: "not a browser",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not match its SHA-256");
    expect(result.stderr).toContain("nothing was installed");
    expect(existsSync(join(prefix, "bin", "blood-browser"))).toBe(false);
    expect(existsSync(prefix) ? readdirSync(prefix) : []).toEqual([]);
  });

  /** A blood-browser that is already there, with what its receipt says. */
  function installed(program: string, receipt: string) {
    const prefix = scratch();
    const bin = join(prefix, "bin");
    mkdirSync(bin);
    scriptFile(join(bin, "blood-browser"), program);
    writeFileSync(join(bin, ".blood-browser-version"), receipt);
    return prefix;
  }
  const again = (prefix: string) =>
    run(["--only", "blood-browser", "--prefix", prefix], {
      ...LINUX_X64,
      curlWrites: "not a browser",
    });

  it("keeps the program it installed, and replaces one that changed since", () => {
    const program = "#!/bin/sh\necho never run >&2\n";
    const digest = createHash("sha256").update(program).digest("hex");
    const receipt = `${pin("BLOOD_BROWSER_VERSION")} ${digest}\n`;
    const same = again(installed(program, receipt));
    expect(same.stderr).toBe("");
    expect(same.status).toBe(0);
    expect(same.stdout).toContain("already installed");
    // It goes on to download, which the stand-in for curl makes fail.
    const changed = again(installed(`${program}# newer\n`, receipt));
    expect(changed.stdout).not.toContain("already installed");
    expect(changed.status).toBe(1);
    expect(changed.stderr).toContain("does not match its SHA-256");
  });

  it("refuses a directory where the program goes", () => {
    const prefix = scratch();
    mkdirSync(join(prefix, "bin", "blood-browser"), { recursive: true });
    const result = again(prefix);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("is a directory");
    expect(readdirSync(join(prefix, "bin", "blood-browser"))).toEqual([]);
  });

  it("the script's pins are the runbook's and AGENTS.md's", () => {
    const text = readFileSync(script, "utf8");
    const runbook = readFileSync(runbookPath, "utf8");
    const agents = readFileSync(agentsPath, "utf8");
    // How AGENTS.md names each engine and its version.
    const named: [string, string][] = [
      ["BLOOD_BROWSER_VERSION", "**Web: `blood-browser`** (v"],
      ["TINYDROID_VERSION", "**Android: Tinydroid** (v"],
    ];
    for (const [name, label] of named) {
      const version = pin(name);
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(agents).toContain(`${label}${version})`);
    }
    // Each sentence of the runbook that names a pin, so neither can go stale.
    const bloodBrowser = pin("BLOOD_BROWSER_VERSION");
    const tinydroid = pin("TINYDROID_VERSION");
    expect(runbook).toContain(
      `The pin is v${bloodBrowser} for blood-browser and v${tinydroid} for Tinydroid.`,
    );
    expect(runbook).toContain(
      `The pin is v${tinydroid}, the version run here.`,
    );
    const hashes = [...text.matchAll(/^([A-Z0-9_]*SHA256)=([0-9a-f]+)$/gm)];
    expect(hashes.length).toBe(4);
    for (const [, name, value] of hashes) {
      expect(value).toMatch(/^[0-9a-f]{64}$/);
      // Defined once, used once: an unused pin would go stale unnoticed.
      expect(text.split(name).length, name).toBe(3);
    }
  });

  it("the runbook sends the reader to the script", () => {
    expect(readFileSync(runbookPath, "utf8")).toContain(
      "scripts/install-test-engines.sh",
    );
  });
});
