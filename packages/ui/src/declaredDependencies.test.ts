import { readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Guard against the phantom-dependency bug class: a source or test file in
 * this package imports a bare specifier that packages/ui/package.json does
 * not declare, so the import only resolves when some other workspace
 * package happens to hoist that module into reach.
 *
 * Include calls through local createRequire bindings, as used by the UI
 * render tests. The workspace root provides vitest only for test files.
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

function parseSource(source: string, file: string) {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  // Bind this file's identifiers without resolving imports or loading libraries.
  const options = { noResolve: true, noLib: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (path) => (path === file ? sourceFile : undefined);
  const program = ts.createProgram([file], options, host);
  return { sourceFile, checker: program.getTypeChecker() };
}

function isCreateRequireImport(node: ts.Declaration): boolean {
  if (
    !ts.isImportSpecifier(node) ||
    (node.propertyName ?? node.name).text !== "createRequire"
  ) {
    return false;
  }
  const specifier = node.parent.parent.parent.moduleSpecifier;
  return (
    ts.isStringLiteral(specifier) &&
    (specifier.text === "node:module" || specifier.text === "module")
  );
}

function isRequireAlias(
  identifier: ts.Identifier,
  checker: ts.TypeChecker,
): boolean {
  const binding = checker.getSymbolAtLocation(identifier)?.valueDeclaration;
  if (!binding || !ts.isVariableDeclaration(binding)) return false;
  const initializer = binding.initializer;
  if (
    !initializer ||
    !ts.isCallExpression(initializer) ||
    !ts.isIdentifier(initializer.expression)
  )
    return false;
  return (
    checker
      .getSymbolAtLocation(initializer.expression)
      ?.declarations?.some(isCreateRequireImport) ?? false
  );
}

function specifierNode(
  node: ts.Node,
  checker: ts.TypeChecker,
): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (!ts.isCallExpression(node)) return undefined;
  const [argument] = node.arguments;
  if (!argument || !ts.isStringLiteral(argument)) return undefined;
  const callee = node.expression;
  if (
    callee.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(callee) &&
      (callee.text === "require" || isRequireAlias(callee, checker)))
  ) {
    return argument;
  }
  return undefined;
}

function specifiersIn(source: string, file = "fixture.ts"): string[] {
  const { sourceFile, checker } = parseSource(source, file);
  const found = new Set<string>();
  function visit(node: ts.Node): void {
    const specifier = specifierNode(node, checker);
    if (specifier && ts.isStringLiteral(specifier)) found.add(specifier.text);
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return [...found];
}

function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    return parts.slice(0, 2).join("/");
  }
  return parts[0] ?? specifier;
}

function undeclaredPackagesIn(
  source: string,
  file: string,
  declared: ReadonlySet<string>,
): string[] {
  const isTest = /\.test\.tsx?$/.test(file);
  const undeclared = new Set<string>();
  for (const specifier of specifiersIn(source, file)) {
    if (
      specifier.startsWith(".") ||
      specifier.startsWith("/") ||
      isBuiltin(specifier)
    )
      continue;
    const name = packageNameOf(specifier);
    if (!declared.has(name) && !(isTest && name === TEST_RUNNER_PACKAGE)) {
      undeclared.add(name);
    }
  }
  return [...undeclared];
}

describe("dependency specifier collection", () => {
  it("ignores commented imports and string fixtures", () => {
    expect(
      specifiersIn(`
      // import "line-comment";
      /* export * from "block-comment"; */
      const fixture = 'import "string-fixture"; require("fixture-load");';
    `),
    ).toEqual([]);
  });

  it("collects static imports, re-exports, and literal load calls", () => {
    expect(
      specifiersIn(`
      import /* c */ "side-effect";
      import value from "value-import";
      import type { T } from "type-import";
      export { value } from "re-export";
      export type { T } from "type-re-export";
      import("dynamic");
      require("commonjs");
      import(nonLiteral);
      require(nonLiteral);
    `),
    ).toEqual([
      "side-effect",
      "value-import",
      "type-import",
      "re-export",
      "type-re-export",
      "dynamic",
      "commonjs",
    ]);
  });

  it("ignores require methods", () => {
    expect(specifiersIn('obj.require("not-a-load");')).toEqual([]);
  });

  it("collects createRequire loads only through the actual bindings", () => {
    expect(
      specifiersIn(`
      import { createRequire } from "node:module";
      vi.mock("react-native", () => {
        const req = createRequire(import.meta.url);
        return req("react-native-web");
      });
      const req = createRequire(import.meta.url);
      const { renderToStaticMarkup } = req("react-dom/server");
      function run(req: (name: string) => void) { req("shadowed-loader"); }
      function make(createRequire: (url: string) => (name: string) => void) {
        const req = createRequire(import.meta.url);
        req("shadowed-factory");
      }
    `),
    ).toEqual(["node:module", "react-native-web", "react-dom/server"]);
  });
});

describe("dependency exemptions", () => {
  it("checks builtins by full specifier", () => {
    expect(
      undeclaredPackagesIn(
        `
      import "path";
      import "node:path";
      import "fs/promises";
      import "path/extra";
      import "node:not-a-builtin";
    `,
        "component.ts",
        new Set(),
      ),
    ).toEqual(["path", "node:not-a-builtin"]);
  });

  it("exempts vitest only in .test.ts and .test.tsx files", () => {
    const source = 'import { expect } from "vitest";';
    const declared = new Set<string>();
    expect(undeclaredPackagesIn(source, "component.tsx", declared)).toEqual([
      "vitest",
    ]);
    expect(undeclaredPackagesIn(source, "component.test.ts", declared)).toEqual(
      [],
    );
    expect(
      undeclaredPackagesIn(source, "component.test.tsx", declared),
    ).toEqual([]);
  });
});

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
    if (pkg.name) declared.add(pkg.name);

    const importersByPackage = new Map<string, Set<string>>();
    for (const file of collectSourceFiles(SRC_DIR)) {
      const source = readFileSync(file, "utf8");
      const relativeFile = relative(PACKAGE_DIR, file);
      for (const name of undeclaredPackagesIn(source, relativeFile, declared)) {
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
