import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ogLocale } from "../apps/app/src/lib/metadata";
import { UI_LOCALES } from "../packages/core/src/index";
import { REQUIRED_LOCALES } from "../tools/i18n-check/i18n-check.mjs";

// Locale parity (D-14: every UI locale has a catalog, a route and metadata).
//
// Failure class it catches: a locale added to or removed from core's
// UI_LOCALES, the one source, without a copy following — the locales
// tools/i18n-check requires, the pages each S1 script checks, and the S1
// og:locale mapping that mirrors the app's ogLocale().
//
// It compares what each copy holds, never source text. An S1 script prints
// its lists in a --print-locales mode that stops before any other work, so
// the guard needs no export or fixture, and how a script declares or reads
// its list (a multiline array, a map or an includes call) is not its business.
// What a script does with its list after printing it is a code review's.

const repoRoot = join(import.meta.dirname, "..");
const S1_ASSERT = "scripts/s1-assert.sh";
const S1_CLUSTER = "scripts/s1-cluster-check.mjs";

/** One run of an S1 script, as Bash or Node reports it. */
function run(
  file: string,
  args: string[],
  directory = repoRoot,
): { status: number | null; stdout: string; stderr: string } {
  const options = { encoding: "utf8", timeout: 10_000 } as const;
  const result =
    file === S1_ASSERT
      ? spawnSync("bash", [join(directory, file), ...args], options)
      : spawnSync(process.execPath, [join(directory, file), ...args], options);
  if (result.error) {
    throw new Error(`could not run ${file}: ${result.error.message}`);
  }
  return result;
}

/**
 * stdout of `file --print-locales`; a run that fails fails the test with the
 * script's own output as the reason.
 */
function printed(file: string, directory = repoRoot): string {
  const { status, stdout, stderr } = run(file, ["--print-locales"], directory);
  if (status !== 0) {
    throw new Error(
      `${file} --print-locales exited ${status}: ${(stdout + stderr).trim()}`,
    );
  }
  return stdout;
}

/** What s1-cluster-check.mjs prints for --print-locales. */
function cluster(): { locales: string[]; ogLocales: Record<string, string> } {
  return JSON.parse(printed(S1_CLUSTER));
}

/** Each copy of the locale list, read the way the guard reads it. */
const COPIES = [
  [
    "tools/i18n-check/i18n-check.mjs REQUIRED_LOCALES",
    (): string[] => [...REQUIRED_LOCALES],
  ],
  [S1_ASSERT, (): string[] => printed(S1_ASSERT).trim().split("\n")],
  [S1_CLUSTER, (): string[] => cluster().locales],
] as const;

const expectedLocales: ReadonlySet<string> = new Set(UI_LOCALES);

/** Every way `locales` differs from core's UI_LOCALES, each naming `source`. */
function localeProblems(source: string, locales: readonly string[]): string[] {
  const problems: string[] = [];
  for (const locale of expectedLocales) {
    if (!locales.includes(locale)) {
      problems.push(`${source}: locale ${locale} is missing`);
    }
  }
  const seen = new Set<string>();
  for (const locale of locales) {
    if (!expectedLocales.has(locale)) {
      problems.push(`${source}: locale ${locale} is not a UI locale`);
    }
    if (seen.has(locale)) {
      problems.push(`${source}: locale ${locale} is listed more than once`);
    }
    seen.add(locale);
  }
  return problems;
}

/** The app's og:locale for every UI locale: what S1 must mirror. */
const expectedOgLocales: Record<string, string> = Object.fromEntries(
  UI_LOCALES.map((locale) => [locale, ogLocale(locale)]),
);

/**
 * Every S1 og:locale that is not the app's, and every mapping key that is
 * missing or is no UI locale.
 */
function ogLocaleProblems(ogLocales: Record<string, string>): string[] {
  const mismatches = Object.entries(expectedOgLocales)
    .filter(
      ([locale, og]) =>
        ogLocales[locale] !== undefined && ogLocales[locale] !== og,
    )
    .map(
      ([locale, og]) =>
        `${S1_CLUSTER}: og:locale for ${locale} is ${JSON.stringify(ogLocales[locale])}, expected ${JSON.stringify(og)}`,
    );
  return [
    ...localeProblems(`${S1_CLUSTER} og:locale keys`, Object.keys(ogLocales)),
    ...mismatches,
  ];
}

// A drifted list starts from what its copy really reports, so a locale added
// to core moves these cases along instead of breaking them.
const first = UI_LOCALES[0];
const last = UI_LOCALES[UI_LOCALES.length - 1];
/** A locale core does not list, whichever locales it gains later. */
const outsider =
  ["it", "ja", "ko"].find((locale) => !expectedLocales.has(locale)) ?? "xx";

const DRIFT: Array<{
  name: string;
  list: (reported: readonly string[]) => string[];
  problem: string;
}> = [
  {
    name: "a missing locale",
    list: (reported) => reported.filter((locale) => locale !== last),
    problem: `locale ${last} is missing`,
  },
  {
    name: "an extra locale",
    list: (reported) => [...reported, outsider],
    problem: `locale ${outsider} is not a UI locale`,
  },
  {
    name: "a duplicate locale",
    list: (reported) => [...reported, first],
    problem: `locale ${first} is listed more than once`,
  },
];

describe.each(COPIES)("%s", (source, reported) => {
  it("lists every UI locale, and nothing else", () => {
    expect(localeProblems(source, reported())).toEqual([]);
  });

  // Each case injects a drifted version of the copy's real list into the
  // comparison, so the proof needs no rewrite of any script.
  it.each(DRIFT)("reports $name", ({ list, problem }) => {
    expect(localeProblems(source, list(reported()))).toEqual([
      `${source}: ${problem}`,
    ]);
  });
});

describe("scripts/s1-cluster-check.mjs og:locale mapping", () => {
  it("maps every UI locale as the app's ogLocale() does", () => {
    expect(ogLocaleProblems(cluster().ogLocales)).toEqual([]);
  });

  it("reports a mapping that differs from ogLocale()", () => {
    expect(
      ogLocaleProblems({ ...cluster().ogLocales, [first]: "xx_XX" }),
    ).toEqual([
      `${S1_CLUSTER}: og:locale for ${first} is "xx_XX", expected ${JSON.stringify(ogLocale(first))}`,
    ]);
  });
});

/**
 * Runs `check` against a temp copy of `file`. A copy has no fixture and no
 * export, so a default run stops at the first thing the script looks for,
 * as it does in a checkout without them.
 */
function withCopy(file: string, check: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "locale-parity-"));
  try {
    mkdirSync(join(directory, "scripts"));
    writeFileSync(join(directory, file), readFileSync(join(repoRoot, file)));
    check(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe.each([S1_ASSERT, S1_CLUSTER])("%s outside --print-locales", (file) => {
  it("prints only for the lone flag, never in place of a check", () => {
    withCopy(file, (directory) => {
      const { status } = run(file, ["--print-locales", "x"], directory);
      expect(status).toBe(1);
    });
  });

  // The printed list is the list the checks use: nothing may change it later.
  it("cannot change its list after declaring it", () => {
    withCopy(file, (directory) => {
      const source = readFileSync(join(directory, file), "utf8");
      const [flag, change] =
        file === S1_ASSERT
          ? ["# --print-locales prints", 'LOCALES+=("xx")\n']
          : ["// --print-locales prints", 'LOCALES.push("xx");\n'];
      expect(source).toContain(flag);
      writeFileSync(
        join(directory, file),
        source.replace(flag, () => change + flag),
      );
      const { status, stdout } = run(file, ["--print-locales"], directory);
      expect(status).not.toBe(0);
      expect(stdout).not.toContain("xx");
    });
  });

  it("keeps its default run and exit code", () => {
    withCopy(file, (directory) => {
      const { status, stdout, stderr } = run(file, [], directory);
      // s1-assert.sh reports a failure on stdout, the cluster check on stderr.
      expect({ status, output: stdout + stderr }).toEqual({
        status: 1,
        output: expect.stringContaining(
          file === S1_ASSERT ? "fixtures/cotijuba/places.json" : "usage:",
        ),
      });
    });
  });
});
