// Local integration check. Run from the repo root with an installed
// checkout of the previous release, migrations through
// 0005_place_details.sql, as the argument. No account or live database is
// used.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

// The contracts entry point imports its package metadata through Metro.
registerHooks({
  load(url, context, next) {
    return next(
      url,
      url.endsWith("/packages/contracts/package.json")
        ? { ...context, importAttributes: { type: "json" } }
        : context,
    );
  },
});
const previous = process.argv[2];
assert(previous, "pass the path to the previous checkout");
const load = (root, path) =>
  import(pathToFileURL(resolve(root, path + ".ts")).href);
const old = await load(previous, "apps/api/src/boats");
const oldSample = await load(previous, "tools/launch/sample-content");
const oldLoader = await load(previous, "tools/launch/content-sql");
const oldContracts = await load(
  previous,
  "packages/contracts/src/checked-content",
);
const { sampleContent } = await load(".", "tools/launch/sample-content");
const { contentSql } = await load(".", "tools/launch/content-sql");
const { checkedContentSchema } = await load(
  ".",
  "packages/contracts/src/checked-content",
);
const { parseSchedule } = await load(".", "apps/api/src/boats");
const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
const dir = resolve(previous, "packages/db/drizzle");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
assert.equal(files.at(-1), "0005_place_details.sql");
for (const file of files) db.exec(readFileSync(resolve(dir, file), "utf8"));
const now = new Date("2026-12-21T17:00:00Z");
const raw = oldSample.sampleContent(now);
const legacy = oldContracts.checkedContentSchema.parse(raw);
assert(checkedContentSchema.safeParse(raw).success);
const reload = () => db.exec(oldLoader.contentSql(legacy, "test"));
const read = () =>
  db
    .prepare(
      "SELECT id,route_from AS routeFrom,route_to AS routeTo,operator,days_of_week AS daysOfWeek,departures,exceptions,valid_from AS validFrom,valid_until AS validUntil FROM boat_schedules ORDER BY id",
    )
    .all()
    .map((row) => ({
      ...row,
      departures: JSON.parse(row.departures),
      exceptions: JSON.parse(row.exceptions),
    }));
reload();
const before = read().map(old.parseSchedule);
assert(before.length > 0 && before.every(Boolean));
db.exec(readFileSync("packages/db/drizzle/0006_boat_details.sql", "utf8"));
assert.deepEqual(read().map(parseSchedule), before);
db.exec(contentSql(checkedContentSchema.parse(sampleContent(now)), "test"));
assert(
  db
    .prepare(
      "SELECT id FROM boat_schedules WHERE json_type(details,'$.fares')='object'",
    )
    .get(),
);
assert.deepEqual(read().map(old.parseSchedule), before);
reload();
assert.deepEqual(read().map(old.parseSchedule), before);
db.close();
console.log(
  "boat rollback: OK — previous parser and loader before and after migration 0006",
);
