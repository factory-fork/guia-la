import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// 06-4b: apps/app/app.config.ts imports the git-ignored
// app.config.generated.js. Root scripts that make Expo read that config must
// compose first, or they fail on a clean runner such as the daily
// "Expo dependency pins" job in scheduled.yml, which runs deps:check right
// after pnpm install.
const COMPOSE_FIRST =
  /^\(test -f apps\/app\/app\.config\.generated\.js \|\| pnpm compose --profile flagship\) && /;

const scripts = (
  JSON.parse(read("package.json")) as { scripts?: Record<string, string> }
).scripts;

it.each([
  ["deps:check", "expo install --check"],
  ["doctor", "expo-doctor"],
])("%s composes the widgets before Expo reads the config", (name, reader) => {
  const script = scripts?.[name] ?? "";
  expect(script, name).toContain(reader);
  expect(script, name).toMatch(COMPOSE_FIRST);
});

// Entry points that serve or export one variant must compose that variant's
// profile every time: an existence check would keep output left by another
// profile (pnpm check composes cotijuba-web), so `pnpm dev` would start the
// flagship app with the Cotijuba widget registry.
it.each([
  ["dev", "flagship", "expo start"],
  ["export:web", "cotijuba-web", "expo export -p web"],
  ["export:web:serra", "serra-web", "expo export -p web"],
])(
  "%s composes its own profile (%s) before Expo starts",
  (name, profile, command) => {
    const script = scripts?.[name] ?? "";
    expect(script, name).toContain(command);
    expect(script, name).toContain(`APP_VARIANT=${profile} `);
    expect(
      script.startsWith(`pnpm compose --profile ${profile} && `),
      name,
    ).toBe(true);
  },
);
