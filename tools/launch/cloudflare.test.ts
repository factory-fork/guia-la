// The owner's commands, run by the real Wrangler against a stand-in for
// Cloudflare on this computer (fake-cloudflare.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  parseCheckedContent,
  type CheckedContent,
} from "../../packages/contracts/src/checked-content";
import {
  JOBS_OFF,
  WEATHER_CRON,
  WEATHER_JOB,
} from "../../apps/api/src/ingest/cron";
import type { WeatherActivation } from "./activation";
import { goBack, putOnline, type Tools } from "./cloudflare";
import { startFakeCloudflare, type FakeCloudflare } from "./fake-cloudflare";
import { sampleContent } from "./sample-content";
import { runWrangler, writeConfig } from "./wrangler";

// The test fixtures default the weather off, whatever the repository's
// committed setting is (tools/launch/activation.ts). The tests that need it
// on switch it here; every other test launches with the fixture's off setting.
const activation = vi.hoisted(() => ({
  weather: "off" as WeatherActivation,
}));
vi.mock("./activation.ts", async (load) => ({
  ...(await load<typeof import("./activation.ts")>()),
  // Read each time a module asks, so a test can switch it.
  get weatherActivation() {
    return activation.weather;
  },
}));

const scratch = mkdtempSync(join(tmpdir(), "launch-commands-"));
let cloudflare: FakeCloudflare;
let said: string[] = [];
let answers: boolean[] = [];
let checked: string[] = [];

beforeAll(async () => {
  cloudflare = await startFakeCloudflare();
  const site = join(scratch, "export");
  for (const path of ["", "en", "pt-BR", "es", "fr", "nl", "de"]) {
    mkdirSync(join(site, path), { recursive: true });
    writeFileSync(join(site, path, "index.html"), "<!doctype html><p>home</p>");
  }
});
afterAll(async () => {
  await cloudflare.close();
  rmSync(scratch, { recursive: true, force: true });
});
beforeEach(() => {
  cloudflare.databases.clear();
  cloudflare.scripts.clear();
  cloudflare.unknown.length = 0;
  cloudflare.accounts.length = 1;
  cloudflare.refuseVersions = false;
  cloudflare.refuseRestores = false;
  cloudflare.refuseRollbacks = false;
  activation.weather = JOBS_OFF;
  said = [];
  answers = [];
  checked = [];
});

function sample(change: Partial<CheckedContent> = {}): CheckedContent {
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  return { ...parsed.value, ...change };
}

const tools: Tools = {
  wrangler: (args, env) =>
    runWrangler(args, {
      ...env,
      CLOUDFLARE_API_BASE_URL: `${cloudflare.url}/client/v4`,
      CLOUDFLARE_API_TOKEN: "rehearsal",
      // The stand-in is on this computer.
      NO_PROXY: "127.0.0.1",
      no_proxy: "127.0.0.1",
    }),
  say: (line) => said.push(line),
  confirm: async () => answers.shift() ?? true,
  buildSite: () => join(scratch, "export"),
  checkSite: async (origin) => void checked.push(origin),
  now: () => new Date(),
  root: join(scratch, "build"),
};

const places = (name: string) =>
  cloudflare.databases
    .get(name)
    ?.db.prepare("SELECT slug FROM places WHERE status = 'published'")
    .all().length;
const launch = (commit: string, content = sample()) =>
  putOnline(tools, { env: "test", content, commit });

describe("putting a version online and going back", () => {
  it("puts no made-up content on the live site", async () => {
    await expect(
      putOnline(tools, { env: "live", content: sample(), commit: "a" }),
    ).rejects.toThrow("made-up content can't go to the live site");
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
  });

  it("changes nothing when the owner says no", async () => {
    answers = [false];
    await expect(launch("a")).rejects.toThrow("Nothing changed");
    expect(cloudflare.databases.size).toBe(0);
    expect(cloudflare.scripts.size).toBe(0);
    expect(said.join("\n")).toContain('"Rehearsal"');
  }, 60_000);

  it("asks which account when the sign-in reaches several", async () => {
    cloudflare.accounts.push({ id: "f".repeat(32), name: "Other" });
    await expect(launch("a")).rejects.toThrow(
      `CLOUDFLARE_ACCOUNT_ID=${"f".repeat(32)}   (Other)`,
    );
    expect(cloudflare.databases.size).toBe(0);
  }, 60_000);

  const cronSettings = {
    env: "test" as const,
    siteDir: join(scratch, "export"),
    databaseId: "0",
    build: { commit: "a", builtAt: "2026-12-28T00:00:00.000Z" },
  };
  const deploy = (dir: string) => {
    const config = writeConfig(cronSettings, dir);
    return tools.wrangler(["deploy", "-c", config, "--autoconfig", "false"]);
  };

  it.each([
    ["off", JOBS_OFF, []],
    ["on", WEATHER_JOB, [WEATHER_CRON]],
  ] as const)(
    "sends the weather cron, and no other, with a deploy while the weather is %s",
    async (_, state, crons) => {
      activation.weather = state;
      await deploy(join(scratch, `cron-${state}`));
      expect(cloudflare.scripts.get("guia-la-test")?.crons).toEqual(crons);
      expect(cloudflare.unknown).toEqual([]);
    },
    60_000,
  );

  // The cron isn't part of a version, so only the next launch takes it away:
  // an empty list, which Wrangler sends as "remove all".
  it("a deploy with the weather off takes away the cron an earlier launch left", async () => {
    activation.weather = WEATHER_JOB;
    await deploy(join(scratch, "cron-on-then-off"));
    expect(cloudflare.scripts.get("guia-la-test")?.crons).toEqual([
      WEATHER_CRON,
    ]);
    activation.weather = JOBS_OFF;
    await deploy(join(scratch, "cron-on-then-off"));
    expect(cloudflare.scripts.get("guia-la-test")?.crons).toEqual([]);
    expect(cloudflare.unknown).toEqual([]);
  }, 60_000);

  // The whole launch, from the command's settings to what Cloudflare holds.
  it("a launch with the weather on sends its cron, and the next launch with the weather off takes it away", async () => {
    activation.weather = WEATHER_JOB;
    await launch("a");
    expect(cloudflare.scripts.get("guia-la-test")?.crons).toEqual([
      WEATHER_CRON,
    ]);
    activation.weather = JOBS_OFF;
    await launch("b");
    expect(cloudflare.scripts.get("guia-la-test")?.crons).toEqual([]);
    expect(cloudflare.unknown).toEqual([]);
  }, 60_000);

  // The owner may launch for a reason that has nothing to do with the weather,
  // so the list says whether this launch starts asking a provider.
  it.each([
    ["off", JOBS_OFF, "  Weather:  off. Nothing asks for a forecast."],
    [
      "on",
      WEATHER_JOB,
      "  Weather:  on. The site asks Open-Meteo for the forecast every hour.",
    ],
  ] as const)(
    "says the weather is %s before asking to go on, and changes nothing on a no",
    async (_, state, line) => {
      activation.weather = state;
      answers = [false];
      // What the command says and asks, in order.
      const order: string[] = [];
      const watching: Tools = {
        ...tools,
        say: (text) => {
          order.push("list");
          tools.say(text);
        },
        confirm: async (question) => {
          order.push(question);
          return tools.confirm(question);
        },
      };
      await expect(
        putOnline(watching, { env: "test", content: sample(), commit: "a" }),
      ).rejects.toThrow("Nothing changed");
      // One list, the account and the weather in it, and then the question.
      expect(order).toEqual(["list", "Go on?"]);
      const list = said[0] ?? "";
      expect(list).toContain('"Rehearsal"');
      expect(list.split("\n")).toContain(line);
      // The provider is named when it is activated, and only then.
      expect(list.includes("Open-Meteo")).toBe(state === WEATHER_JOB);
      expect(cloudflare.scripts.size).toBe(0);
      expect(cloudflare.databases.size).toBe(0);
    },
    60_000,
  );

  it("puts checked content on the live site and its domain, and leaves the test site alone", async () => {
    const live = "guia-la-live";
    const content = sample({ sample: false });
    const origin = await putOnline(tools, {
      env: "live",
      content,
      commit: "a",
      domain: "example.org",
    });
    expect(origin).toBe("https://example.org");
    expect(said.join("\n")).toMatch(
      /Domain: +example\.org, instead of what answers there now/,
    );
    expect([...cloudflare.scripts.keys()]).toEqual([live]);
    expect(cloudflare.scripts.get(live)?.domains).toEqual(["example.org"]);
    expect(places(live)).toBe(content.places.length);
    // Created and still empty.
    expect(() => places("guia-la-test")).toThrow("no such table");
    expect(cloudflare.unknown).toEqual([]);
  }, 60_000);

  // One long journey: every step is several real Wrangler runs.
  it("launches, replaces, goes back, launches again, and stops for editors", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;

    // The first launch creates both databases and one Worker, on no domain.
    expect(await launch("a".repeat(40), all)).toBe(
      "https://guia-la-test.rehearsal.workers.dev",
    );
    expect(checked).toEqual(["https://guia-la-test.rehearsal.workers.dev"]);
    expect([...cloudflare.databases.keys()]).toEqual([test, "guia-la-live"]);
    expect([...cloudflare.scripts.keys()]).toEqual([test]);
    expect(cloudflare.scripts.get(test)?.domains).toEqual([]);
    expect(places(test)).toBe(all.places.length);
    const first = online();
    await expect(goBack(tools, "test")).rejects.toThrow("no earlier version");

    // The second replaces its content; a no to going back keeps it.
    await launch("b", fewer);
    const second = online();
    expect(places(test)).toBe(fewer.places.length);
    answers = [false];
    await expect(goBack(tools, "test")).rejects.toThrow("Nothing changed");
    // The owner has to see which account and which site this changes.
    expect(said.at(-1)).toContain(
      'the test site back in the Cloudflare account "Rehearsal"',
    );
    expect(online()).toBe(second);

    // A launch that Cloudflare refuses halfway leaves the site as it was.
    cloudflare.refuseVersions = true;
    await expect(launch("refused", all)).rejects.toThrow("Refused for a test");
    cloudflare.refuseVersions = false;
    expect(online()).toBe(second);
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("as it was");

    // Going back brings back the version and the data it had.
    await goBack(tools, "test");
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);

    // The same content again: D1 must not take the file for one it loaded.
    await launch("c", fewer);
    expect(places(test)).toBe(fewer.places.length);

    // Back from there is the version that was online, not the dropped one.
    await goBack(tools, "test");
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);

    // Loading would undo what an editor did, so nothing is loaded.
    cloudflare.databases
      .get(test)
      ?.db.exec(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
      );
    await expect(launch("d", fewer)).rejects.toThrow("Editors have worked");
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 180_000);

  // Cloudflare can fail between the two halves of going back.
  it("finishes going back on a second try, whichever half failed", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    await launch("a", all);
    const first = online();
    // Include the draft shared by the drivers as well as published places.
    const before = cloudflare.databases
      .get(test)!
      .db.prepare(
        "SELECT slug, status, content, NULL AS details FROM places ORDER BY slug",
      )
      .all();
    // Simulate the last release before 0005, with existing places.
    cloudflare.databases
      .get(test)!
      .db.exec(
        "ALTER TABLE places DROP COLUMN details; DELETE FROM d1_migrations WHERE name = '0005_place_details.sql';",
      );
    await launch("b", fewer);
    const second = online();

    // A passing fault: the owner says no to bringing back only the version.
    cloudflare.refuseRestores = true;
    answers = [true, false];
    await expect(goBack(tools, "test")).rejects.toThrow("Nothing changed");
    cloudflare.refuseRestores = false;
    // Nothing moved, so the same command still knows what to bring back.
    expect(online()).toBe(second);
    expect(places(test)).toBe(fewer.places.length);

    cloudflare.refuseRollbacks = true;
    await expect(goBack(tools, "test")).rejects.toThrow("Refused for a test");
    cloudflare.refuseRollbacks = false;
    expect(said.at(-1)).toContain("Run the same command again");

    // Data is back but the new Worker still projects places.details.
    expect(online()).toBe(second);
    expect(
      cloudflare.databases
        .get(test)!
        .db.prepare(
          "SELECT slug, status, content, places.details FROM places ORDER BY slug",
        )
        .all(),
    ).toEqual(before);

    await goBack(tools, "test");
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 180_000);

  it("brings back the version alone when its data is too old", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    await launch("a", all);
    const first = online();
    await launch("b", fewer);

    // Cloudflare keeps the data for 7 days.
    cloudflare.refuseRestores = true;
    await goBack(tools, "test");
    expect(online()).toBe(first);
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("with today's data");
  }, 180_000);
});
