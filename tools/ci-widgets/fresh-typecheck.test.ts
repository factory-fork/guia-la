import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
);

it("typechecks the app in a fresh checkout without generated output", () => {
  const checkout = mkdtempSync(join(tmpdir(), "guia-fresh-typecheck-"));
  const tracked = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    env,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);

  for (const file of tracked) {
    const destination = join(checkout, file);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(root, file), destination);
  }

  const directories = new Set([".", ...tracked.map((file) => dirname(file))]);
  for (const directory of directories) {
    const modules = resolve(root, directory, "node_modules");
    if (existsSync(modules)) {
      symlinkSync(modules, join(checkout, directory, "node_modules"), "dir");
    }
  }

  expect(existsSync(join(checkout, "apps/app/src/generated"))).toBe(false);
  const result = spawnSync("pnpm", ["--dir", "apps/app", "typecheck"], {
    cwd: checkout,
    env,
    encoding: "utf8",
    timeout: 55_000,
  });
  expect(
    result.status,
    `${result.error ?? ""}\n${result.stdout}\n${result.stderr}`,
  ).toBe(0);
}, 60_000);
