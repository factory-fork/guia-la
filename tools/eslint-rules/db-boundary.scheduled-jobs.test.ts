import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./db-boundary.mjs";

/**
 * The one name issue #228 adds to what the entry may read directly:
 * env.SCHEDULED_JOBS, read once per cron event to refuse the made-up tide job
 * on a launched site. One more name loosens a check (approval list item 7),
 * so these hold the loosening to exactly that: a fixed read, in the entry.
 * The committed entry itself is linted in db-boundary.policy.test.ts.
 */

const ENTRY = "apps/api/src/index.ts";
const APP = "apps/api/src/app.ts";

function lint(source: string, filename: string) {
  return new Linter().verify(
    source,
    [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tseslint.parser },
        plugins: { "db-boundary": plugin },
        rules: { "db-boundary/no-raw-db": "error" },
      },
    ],
    { filename },
  );
}
const flagged = (src: string, file: string) =>
  expect(lint(src, file).length).toBeGreaterThan(0);
const entry = (body: string) =>
  "export default { async scheduled(event, env) { " + body + " } };";

describe("the SCHEDULED_JOBS var in the entry (issue #228)", () => {
  it("passes a fixed read of it in the entry", () => {
    expect(lint(entry("return env.SCHEDULED_JOBS;"), ENTRY)).toEqual([]);
    // The entry's own use: it hands the value on, never the env.
    expect(
      lint(
        'import { createRepositoryContext } from "@guia-la/db";\n' +
          entry(
            "const jobs = env.SCHEDULED_JOBS; if (!allowed(jobs)) return []; return run(event, createRepositoryContext(env));",
          ),
        ENTRY,
      ),
    ).toEqual([]);
  });

  it("allows the read only: assignment, update and deletion are flagged", () => {
    for (const code of [
      'env.SCHEDULED_JOBS = "tides";',
      'env.SCHEDULED_JOBS += ",tides";',
      "env.SCHEDULED_JOBS++;",
      "--env.SCHEDULED_JOBS;",
      "delete env.SCHEDULED_JOBS;",
      "for (env.SCHEDULED_JOBS of []) {}",
      "({ SCHEDULED_JOBS: env.SCHEDULED_JOBS } = {});",
      "[env.SCHEDULED_JOBS] = [];",
      '[env.SCHEDULED_JOBS = "x"] = [];',
    ]) {
      flagged(entry(code), ENTRY);
    }
  });

  it("a destructuring default is a read, not a write", () => {
    expect(
      lint(
        entry("let y = {}; ({ a = env.SCHEDULED_JOBS } = y); return a;"),
        ENTRY,
      ),
    ).toEqual([]);
  });

  it("flags the read unless it is a fixed member of env itself", () => {
    for (const code of [
      'return env["SCHEDULED_JOBS"];',
      "const e = env; return e.SCHEDULED_JOBS;",
      "const k = 'SCHEDULED_JOBS'; return env[k];",
      "return { jobs: env.SCHEDULED_JOBS, ...env };",
    ]) {
      flagged(entry(code), ENTRY);
    }
  });

  it("flags names that only look like it, and the other bindings", () => {
    for (const code of [
      "return env.SCHEDULED_JOB;",
      "return env.SCHEDULED_JOBS_LIST;",
      "return env.SCHEDULED;",
      "return env.DB;",
      "return env.ACCESS_AUD;",
    ]) {
      flagged(entry(code), ENTRY);
    }
  });

  it("flags the fixed read in every other app file, the API's own modules too", () => {
    for (const file of [
      APP,
      "apps/api/src/scheduled.ts",
      "apps/api/src/routes/v1/x.ts",
    ]) {
      flagged(entry("return env.SCHEDULED_JOBS;"), file);
    }
  });
});
