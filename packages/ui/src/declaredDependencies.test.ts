import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Guard against the phantom-dependency bug class: a source or test file in
 * this package imports a bare specifier that packages/ui/package.json does
 * not declare, so the import only resolves when some other workspace
 * package happens to hoist that module into reach.
 *
 * Two collection details matter here. CommonJS loads reached through a
 * createRequire alias are collected as well as plain require calls: test
 * files in this package bind createRequire under a short local name and
 * load modules through it, which a plain require pattern would miss. And
 * the test runner package is exempt: it is declared by the workspace root
 * package.json that provides the runner for this suite, and every test
 * file in this package imports it, so naming it would bury the undeclared
 * dependency this guard exists to catch.
 */

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = resolve(SRC_DIR, "..");
const PACKAGE_JSON_PATH = resolve(PACKAGE_DIR, "package.json");
const TEST_RUNNER_PACKAGE = "vitest";

interface PackageJsonShape {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function specifiersIn(source: string): string[] {
  const found = new Set<string>();
  const patterns: RegExp[] = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']/g,
  ];
  const aliases = new Set<string>(["require"]);
  const aliasDeclaration =
    /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*createRequire\s*\(/g;
  for (const match of source.matchAll(aliasDeclaration)) {
    const alias = match[1];
    if (alias) aliases.add(alias);
  }
  for (const alias of aliases) {
    patterns.push(
      new RegExp(`\\b${escapeRegExp(alias)}\\s*\\(\\s*["']([^"']+)["']`, "g"),
    );
  }
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier) found.add(specifier);
    }
  }
  return [...found];
}

function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    return parts.slice(0, 2).join("/");
  }
  return parts[0] ?? specifier;
}

describe("packages/ui declared dependencies", () => {
  it("imports only bare specifiers declared in packages/ui/package.json", () => {
    const pkg = JSON.parse(
      readFileSync(PACKAGE_JSON_PATH, "utf8"),
    ) as PackageJsonShape;
    const declared = new Set<string>([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}),
    ]);
    const builtins = new Set(builtinModules);
    const ignoredPackages = new Set<string>([TEST_RUNNER_PACKAGE]);
    if (pkg.name) ignoredPackages.add(pkg.name);

    const importersByPackage = new Map<string, Set<string>>();
    for (const file of collectSourceFiles(SRC_DIR)) {
      const source = readFileSync(file, "utf8");
      const relativeFile = relative(PACKAGE_DIR, file);
      for (const specifier of specifiersIn(source)) {
        if (
          specifier.startsWith(".") ||
          specifier.startsWith("/") ||
          specifier.startsWith("node:")
        ) {
          continue;
        }
        const name = packageNameOf(specifier);
        if (
          ignoredPackages.has(name) ||
          builtins.has(specifier) ||
          builtins.has(name)
        ) {
          continue;
        }
        if (declared.has(name)) continue;
        const importers = importersByPackage.get(name) ?? new Set<string>();
        importers.add(relativeFile);
        importersByPackage.set(name, importers);
      }
    }

    const undeclared = [...importersByPackage.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([name, importers]) =>
          `${name} — imported by ${[...importers].sort().join(", ")}`,
      );

    expect(
      undeclared,
      undeclared.length > 0
        ? `Bare specifiers not declared in packages/ui/package.json:\n${undeclared.join("\n")}`
        : undefined,
    ).toEqual([]);
  });
});
