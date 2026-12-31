// The owner's commands, run by the real cf CLI against a stand-in for
// Cloudflare on this computer (fake-cloudflare.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterAll,
  afterEach,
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
import { cfEnv, runCf } from "./cf";
import { writeCfConfig } from "./worker-config";

// The weather is off in the repository (tools/launch/activation.ts) until the
// owner approves D-32. The tests that need it on switch it here; every other
// test launches with the committed setting, off.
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
let savedAccountId: string | undefined;

beforeEach(() => {
  savedAccountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  cloudflare.databases.clear();
  cloudflare.scripts.clear();
  cloudflare.unknown.length = 0;
  cloudflare.writes.length = 0;
  cloudflare.accounts.length = 1;
  cloudflare.refuseVersions = false;
  cloudflare.refuseRestores = false;
  cloudflare.refuseRollbacks = false;
  cloudflare.refuseDomains = false;
  cloudflare.secretsChanged = false;
  cloudflare.lastDeployedFrom = "cf";
  activation.weather = JOBS_OFF;
  said = [];
  answers = [];
  checked = [];
});
afterEach(() => {
  if (savedAccountId === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
  else process.env.CLOUDFLARE_ACCOUNT_ID = savedAccountId;
});

function sample(change: Partial<CheckedContent> = {}): CheckedContent {
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  return { ...parsed.value, ...change };
}

const tools: Tools = {
  cf: async (args, env, cwd) => {
    const output = await runCf(
      args,
      {
        ...env,
        CLOUDFLARE_API_BASE_URL: `${cloudflare.url}/client/v4`,
        CLOUDFLARE_API_TOKEN: "rehearsal",
        // The stand-in is on this computer.
        NO_PROXY: "127.0.0.1",
        no_proxy: "127.0.0.1",
      },
      cwd,
    );
    // In the rehearsal the explicit token *is* the credential, so `cf` marks
    // the profile overridden. Real launches strip it and refuse that state.
    if (args[0] === "auth" && args[1] === "whoami") {
      const who = JSON.parse(output) as {
        profile?: { overridden?: boolean };
      };
      if (who.profile) delete who.profile.overridden;
      return JSON.stringify(who);
    }
    return output;
  },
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
const launch = (commit: string, content = sample(), t: Tools = tools) =>
  putOnline(t, { env: "test", content, commit });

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

  it("uses CLOUDFLARE_ACCOUNT_ID when it belongs to the profile", async () => {
    const otherId = "f".repeat(32);
    cloudflare.accounts.push({ id: otherId, name: "Other" });
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", otherId);
    try {
      answers = [false];
      await expect(launch("a")).rejects.toThrow("Nothing changed");
      expect(said.join("\n")).toContain('"Other"');
      expect(cloudflare.databases.size).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it("refuses CLOUDFLARE_ACCOUNT_ID when it is not in the profile accounts", async () => {
    const otherId = "f".repeat(32);
    const missingId = "e".repeat(32);
    cloudflare.accounts.push({ id: otherId, name: "Other" });
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", missingId);
    try {
      await expect(launch("a")).rejects.toThrow(
        `CLOUDFLARE_ACCOUNT_ID=${otherId}   (Other)`,
      );
      expect(cloudflare.databases.size).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  const cronSettings = {
    env: "test" as const,
    siteDir: join(scratch, "export"),
    databaseId: "0",
    build: { commit: "a", builtAt: "2026-12-28T00:00:00.000Z" },
  };
  const deploy = async (dir: string) => {
    const configDir = writeCfConfig(cronSettings, dir);
    await tools.cf(["deploy"], undefined, configDir);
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

  // The cron isn't part of a version, and cf 1.4.0 can't take one away: it
  // drops an empty list of schedules. So a launch with the weather off has to
  // name no job, and the API refuses the cron that is left (apps/api
  // scheduled.ts). The runbook says how to remove it by hand.
  it("a launch with the weather off names no job, though the cron of an earlier launch stays", async () => {
    const worker = () => cloudflare.scripts.get("guia-la-test");
    activation.weather = WEATHER_JOB;
    await launch("a");
    expect(worker()?.crons).toEqual([WEATHER_CRON]);
    expect(worker()?.vars).toEqual({ SCHEDULED_JOBS: WEATHER_JOB });
    activation.weather = JOBS_OFF;
    await launch("b");
    expect(worker()?.vars).toEqual({ SCHEDULED_JOBS: JOBS_OFF });
    expect(worker()?.crons).toEqual([WEATHER_CRON]);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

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

  // One long journey: every step is several real cf runs.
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

  it("goes back twice: A -> B -> C -> B -> A with their data", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const none = sample({ places: all.places.slice(4) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    await launch("a", all);
    const first = online();
    await launch("b", fewer);
    const second = online();
    await launch("c", none);
    const third = online();
    expect(second).not.toBe(first);
    expect(third).not.toBe(second);

    await goBack(tools, "test");
    expect(online()).toBe(second);
    expect(online()).not.toBe(third);
    expect(places(test)).toBe(fewer.places.length);

    await goBack(tools, "test");
    expect(online()).toBe(first);
    expect(online()).not.toBe(second);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("refuses to go back when a deployment has a traffic split", async () => {
    const split: Tools = {
      ...tools,
      cf: async (args) => {
        if (args[0] === "workers" && args[1] === "deployments") {
          return JSON.stringify({
            deployments: [
              {
                created_on: "2026-12-27T10:00:00Z",
                versions: [
                  { version_id: "a", percentage: 50 },
                  { version_id: "b", percentage: 50 },
                ],
              },
              {
                created_on: "2026-12-27T09:00:00Z",
                versions: [{ version_id: "c", percentage: 100 }],
              },
            ],
          });
        }
        return tools.cf(args);
      },
    };
    await expect(goBack(split, "test")).rejects.toThrow("traffic split");
    expect(said).toEqual([]);
  });

  it("refuses to launch when the current deployment has a traffic split", async () => {
    let built = false;
    let confirmed = false;
    const split: Tools = {
      ...tools,
      buildSite: () => {
        built = true;
        return tools.buildSite("test");
      },
      confirm: async () => {
        confirmed = true;
        return true;
      },
      cf: async (args, env, cwd) => {
        if (
          args[0] === "workers" &&
          args[1] === "deployments" &&
          args[2] === "list"
        ) {
          return JSON.stringify({
            deployments: [
              {
                created_on: "2026-12-27T10:00:00Z",
                versions: [
                  { version_id: "a", percentage: 50 },
                  { version_id: "b", percentage: 50 },
                ],
              },
            ],
          });
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(launch("c", sample(), split)).rejects.toThrow("traffic split");
    expect(built).toBe(false);
    expect(confirmed).toBe(false);
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
    expect(cloudflare.scripts.size).toBe(0);
  });

  it("leaves alone a traffic split that starts after its check, and the data as it was", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const script = cloudflare.scripts.get(test)!;
    const split = {
      id: "split",
      created_on: "2026-12-27T10:00:00Z",
      author_email: "owner@example.org",
      source: "dash",
      strategy: "percentage" as const,
      annotations: {},
      versions: [
        { version_id: script.versions[0]!.id, percentage: 50 },
        { version_id: script.versions[1]!.id, percentage: 50 },
      ],
    };
    // Someone starts a split while this launch builds its site, which is
    // after the launch's own look at the deployments.
    const racing: Tools = {
      ...tools,
      buildSite: () => {
        script.deployments.push(split);
        return tools.buildSite("test");
      },
    };
    await expect(launch("c", all, racing)).rejects.toThrow("traffic split");
    // Cloudflare still sends half the visitors to each older version.
    expect(cloudflare.scripts.get(test)?.deployments.at(-1)).toBe(split);
    expect(cloudflare.scripts.get(test)?.versions).toHaveLength(2);
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts the data back when a split starts while the content loads", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const script = cloudflare.scripts.get(test)!;
    // After this command's last look, so only cf itself can refuse it.
    const racing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        const out = await tools.cf(args, env, cwd);
        if (args.includes("--sql:file")) {
          script.deployments.push({
            ...script.deployments.at(-1)!,
            id: "split",
            annotations: {},
            versions: script.versions.slice(0, 2).map((v) => ({
              version_id: v.id,
              percentage: 50,
            })),
          });
        }
        return out;
      },
    };
    await expect(launch("c", all, racing)).rejects.toThrow("cf deploy");
    expect(script.deployments.at(-1)?.id).toBe("split");
    expect(script.versions).toHaveLength(2);
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  // Neither command waits for a second answer halfway: it puts everything back
  // and names the flag for a new run, which checks everything again.
  it("goes back over a changed Worker secret only with its flag", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    const goBackWith = goBack as (
      tools: Tools,
      env: "test",
      options?: { withTodaysSecrets?: boolean },
    ) => Promise<void>;
    await launch("a", all);
    const first = online();
    await launch("b", fewer);
    const second = online();
    cloudflare.secretsChanged = true;

    await expect(goBackWith(tools, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*same command again with --with-todays-secrets/,
    );
    // The newer version keeps its own data.
    expect(online()).toBe(second);
    expect(places(test)).toBe(fewer.places.length);

    await goBackWith(tools, "test", { withTodaysSecrets: true });
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("replaces a change made outside these commands only with its flag, and never a split", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    const replacing = (content: CheckedContent, t: Tools = tools) =>
      putOnline(
        t,
        Object.assign(
          { env: "test" as const, content, commit: "b" },
          { replaceSettings: true },
        ),
      );
    await launch("a", all);
    const first = online();
    // Going back may count as a change through the API.
    cloudflare.lastDeployedFrom = "api";

    await expect(launch("b", fewer)).rejects.toThrow("--replace-settings");
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(said.at(-1)).toContain("as it was");

    await replacing(fewer);
    expect(online()).not.toBe(first);
    expect(places(test)).toBe(fewer.places.length);

    // A split that starts between the question and the first change stays.
    const script = cloudflare.scripts.get(test)!;
    const split = {
      id: "split",
      created_on: "2026-12-27T10:00:00Z",
      author_email: "owner@example.org",
      source: "dash",
      strategy: "percentage" as const,
      annotations: {},
      versions: [
        { version_id: script.versions[0]!.id, percentage: 50 },
        { version_id: script.versions[1]!.id, percentage: 50 },
      ],
    };
    const racing: Tools = {
      ...tools,
      buildSite: () => {
        script.deployments.push(split);
        return tools.buildSite("test");
      },
    };
    await expect(replacing(all, racing)).rejects.toThrow("traffic split");
    expect(script.deployments.at(-1)).toBe(split);
    expect(script.versions).toHaveLength(2);
    expect(places(test)).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it.each([
    {
      history: "an older canary of this version",
      online: ["c", "b", "ac", "a"],
      back: "b",
    },
    { history: "its own rollout", online: ["b", "ab", "a"], back: "a" },
    {
      history: "a return to this version",
      online: ["b", "c", "b", "a"],
      back: "a",
    },
  ])("goes back to $back past $history", async ({ online, back }) => {
    const uploaded = ["c", "b", "a"].map((id, i) => ({
      id,
      created_on: `2026-12-27T0${9 - i}:00:00Z`,
    }));
    const sent: string[] = [];
    const history: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] !== "workers") return tools.cf(args, env, cwd);
        if (args[1] === "versions") return JSON.stringify({ items: uploaded });
        if (args[2] === "create") {
          sent.push(args[args.indexOf("--body") + 1]!);
          return "{}";
        }
        // One letter is a full deployment, two are a split.
        return JSON.stringify({
          deployments: online.map((ids) => ({
            versions: [...ids].map((version_id) => ({
              version_id,
              percentage: 100 / ids.length,
            })),
          })),
        });
      },
    };
    await goBack(history, "test");
    expect(
      sent.map((body) => (JSON.parse(body) as { versions: unknown }).versions),
    ).toEqual([[{ version_id: back, percentage: 100 }]]);
  });

  it("keeps what an editor saves just before a restore that it undoes", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    cloudflare.secretsChanged = true;
    let saved = false;
    const editing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args.includes("restore") && !saved) {
          saved = true;
          cloudflare.databases
            .get(test)!
            .db.exec(
              "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
            );
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(goBack(editing, "test")).rejects.toThrow(
      "--with-todays-secrets",
    );
    expect(saved).toBe(true);
    expect(
      cloudflare.databases
        .get(test)!
        .db.prepare("SELECT id FROM editor_roles")
        .all(),
    ).toHaveLength(1);
    expect(places(test)).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("keeps what an editor saves between the load and a refused deploy", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    cloudflare.lastDeployedFrom = "api";
    const editing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") {
          cloudflare.databases
            .get(test)!
            .db.exec(
              "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
            );
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(launch("b", fewer, editing)).rejects.toThrow("conflicts");
    expect(
      cloudflare.databases
        .get(test)!
        .db.prepare("SELECT id FROM editor_roles")
        .all(),
    ).toHaveLength(1);
    // The version online has the new content, and the owner is told so.
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).toMatch(/An editor saved work[\s\S]*bookmark/);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("names both failures when it can't tell whether an editor saved work", async () => {
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    cloudflare.lastDeployedFrom = "api";
    let refused = false;
    const failing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (refused && args[1] === "query") throw new Error("D1 is away");
        if (args[0] === "deploy") refused = true;
        return tools.cf(args, env, cwd);
      },
    };
    await expect(launch("b", fewer, failing)).rejects.toThrow("conflicts");
    expect(said.at(-1)).toMatch(/D1 is away[\s\S]*bookmark/);
    expect(said.at(-1)).not.toContain("as it was");
    // Unknown is not a no: nothing was put back over a possible edit.
    expect(places("guia-la-test")).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it.each(["a failed launch", "a refused return", "a failed return"])(
    "names the bookmark of the data that a restore replaced in %s",
    async (path) => {
      const all = sample();
      const fewer = sample({ places: all.places.slice(2) });
      await launch("a", all);
      if (path !== "a failed launch") await launch("b", fewer);
      cloudflare.secretsChanged = path === "a refused return";
      let replaced: string | undefined;
      const watching: Tools = {
        ...tools,
        cf: async (args, env, cwd) => {
          if (args[0] === "deploy") throw new Error("Cloudflare is away");
          if (args[2] === "create" && path === "a failed return") {
            throw new Error("Cloudflare is away");
          }
          const out = await tools.cf(args, env, cwd);
          if (args[2] === "restore") {
            replaced = (JSON.parse(out) as { previous_bookmark: string })
              .previous_bookmark;
            // Only the first restore works.
            cloudflare.refuseRestores = true;
          }
          return out;
        },
      };
      const failure: unknown = await (
        path === "a failed launch"
          ? launch("b", fewer, watching)
          : goBack(watching, "test")
      ).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect(replaced).toBeTruthy();
      expect([...said, String(failure)].join("\n")).toContain(
        `bookmark ${replaced}`,
      );
      expect(cloudflare.unknown).toEqual([]);
    },
    240_000,
  );

  it("says where the data is when it undoes a restore, or can't", async () => {
    const all = sample();
    await launch("a", all);
    await launch("b", sample({ places: all.places.slice(2) }));
    cloudflare.secretsChanged = true;
    await expect(goBack(tools, "test")).rejects.toThrow(
      /with-todays-secrets[\s\S]*bookmark/,
    );
    const failing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        // The first restore works, and the one that undoes it doesn't.
        if (args[2] === "create") cloudflare.refuseRestores = true;
        return tools.cf(args, env, cwd);
      },
    };
    await expect(goBack(failing, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*still has the older data[\s\S]*with-todays-secrets/,
    );
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("keeps what an editor saves after a restore that Cloudflare then refuses", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    cloudflare.secretsChanged = true;
    const editing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[2] === "create") {
          cloudflare.databases
            .get(test)!
            .db.exec(
              "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
            );
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(goBack(editing, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*older data[\s\S]*saved work[\s\S]*bookmark[\s\S]*with-todays-secrets/,
    );
    expect(
      cloudflare.databases
        .get(test)!
        .db.prepare("SELECT id FROM editor_roles")
        .all(),
    ).toHaveLength(1);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("keeps what an editor saves right after a restore, before anything else runs", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    cloudflare.secretsChanged = true;
    let saved = false;
    const editing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        const out = await tools.cf(args, env, cwd);
        if (args[2] === "restore" && !saved) {
          saved = true;
          cloudflare.databases
            .get(test)!
            .db.exec(
              "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('r', 'a@example.org', 'cotijuba', 'editor')",
            );
        }
        return out;
      },
    };
    await expect(goBack(editing, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*older data[\s\S]*saved work[\s\S]*bookmark[\s\S]*with-todays-secrets/,
    );
    expect(saved).toBe(true);
    expect(
      cloudflare.databases
        .get(test)!
        .db.prepare("SELECT id FROM editor_roles")
        .all(),
    ).toHaveLength(1);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("undoes nothing for a version that doesn't say how many edits there were", async () => {
    const all = sample();
    await launch("a", all);
    // What a launch wrote before it recorded the edits.
    const older: Tools = {
      ...tools,
      cf: (args, env, cwd) =>
        tools.cf(
          args.map((arg) => arg.replace(/ edits:\d+/, "")),
          env,
          cwd,
        ),
    };
    await launch("b", sample({ places: all.places.slice(2) }), older);
    cloudflare.secretsChanged = true;
    await expect(goBack(tools, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*older data[\s\S]*couldn't check[\s\S]*bookmark[\s\S]*with-todays-secrets/,
    );
    expect(places("guia-la-test")).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("shows why a launch failed, and the bookmark, when the data can't be put back", async () => {
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    let bookmark: string | undefined;
    const failing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") throw new Error("Cloudflare is away");
        if (args[2] === "restore") throw new Error("no restore today");
        const out = await tools.cf(args, env, cwd);
        if (args[2] === "get-bookmark") {
          bookmark = (JSON.parse(out) as { bookmark: string }).bookmark;
        }
        return out;
      },
    };
    await expect(launch("b", fewer, failing)).rejects.toThrow(
      "Cloudflare is away",
    );
    expect(bookmark).toBeTruthy();
    expect(said.at(-1)).toContain("no restore today");
    expect(said.at(-1)).toContain(`bookmark ${bookmark}`);
    expect(said.at(-1)).not.toContain("as it was");
    expect(places("guia-la-test")).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("keeps the new data when the new version went online before the launch failed", async () => {
    const live = "guia-la-live";
    const all = sample({ sample: false });
    const fewer = sample({ sample: false, places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(live)?.deployments.at(-1)?.versions[0]?.version_id;
    const put = (content: CheckedContent, commit: string, domain?: string) =>
      putOnline(tools, { env: "live", content, commit, domain });
    await put(all, "a");
    const first = online();

    // cf connects the domain last, when the new version has all the traffic.
    cloudflare.refuseDomains = true;
    await expect(put(fewer, "b", "example.org")).rejects.toThrow(
      "Domain refused for a test",
    );
    cloudflare.refuseDomains = false;
    expect(online()).not.toBe(first);
    expect(places(live)).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("is online");
    expect(said.at(-1)).not.toContain("as it was");

    // Going back still knows the version and the data from before.
    await goBack(tools, "live");
    expect(online()).toBe(first);
    expect(places(live)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts no data back when other traffic replaced the version from before", async () => {
    const live = "guia-la-live";
    const all = sample({ sample: false });
    const fewer = sample({ sample: false, places: all.places.slice(2) });
    const put = (t: Tools, content: CheckedContent, domain?: string) =>
      putOnline(t, { env: "live", content, commit: "a", domain });
    await put(tools, all);
    const deployments = () => cloudflare.scripts.get(live)!.deployments;
    // The new version goes online, its domain fails, and someone splits the
    // traffic before this command looks at what is online.
    const splitting: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        try {
          return await tools.cf(args, env, cwd);
        } catch (error) {
          if (args[0] === "deploy") {
            const [before, after] = deployments().slice(-2);
            deployments().push({
              ...after!,
              id: "split",
              annotations: {},
              versions: [before!, after!].map((d) => ({
                version_id: d.versions[0]!.version_id,
                percentage: 50,
              })),
            });
          }
          throw error;
        }
      },
    };
    cloudflare.refuseDomains = true;
    await expect(put(splitting, fewer, "example.org")).rejects.toThrow(
      "Domain refused for a test",
    );
    expect(deployments().at(-1)?.id).toBe("split");
    expect(places(live)).toBe(fewer.places.length);
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("keeps the data of a first launch that went online without its message", async () => {
    const live = "guia-la-live";
    const content = sample({ sample: false });
    const unnamed: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        try {
          return await tools.cf(args, env, cwd);
        } catch (error) {
          for (const d of cloudflare.scripts.get(live)?.deployments ?? []) {
            d.annotations = {};
          }
          throw error;
        }
      },
    };
    cloudflare.refuseDomains = true;
    await expect(
      putOnline(unnamed, {
        env: "live",
        content,
        commit: "a",
        domain: "example.org",
      }),
    ).rejects.toThrow("Domain refused for a test");
    expect(cloudflare.scripts.get(live)?.deployments).toHaveLength(1);
    expect(places(live)).toBe(content.places.length);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts no data back under another launch that finished in the meantime, also with --replace-settings", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") throw new Error("Cloudflare is away");
        const out = await tools.cf(args, env, cwd);
        if (args.includes("--sql:file")) {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
        }
        return out;
      },
    };
    await expect(
      putOnline(overtaken, {
        env: "test",
        content: fewer,
        commit: "b",
        replaceSettings: true,
      }),
    ).rejects.toThrow("Cloudflare is away");
    expect(places(test)).toBe(fewer.places.length);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("offers no way back when a first launch went online but didn't finish", async () => {
    cloudflare.refuseDomains = true;
    await expect(
      putOnline(tools, {
        env: "live",
        content: sample({ sample: false }),
        commit: "a",
        domain: "example.org",
      }),
    ).rejects.toThrow("Domain refused for a test");
    expect(said.at(-1)).toContain("is online");
    expect(said.at(-1)).not.toContain("launch:back");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts no data back under an older version that launch:back brought back meanwhile", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    await launch("a", all);
    const first = online();
    await launch("b", fewer);
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") throw new Error("Cloudflare is away");
        const out = await tools.cf(args, env, cwd);
        if (args.includes("--sql:file")) await goBack(tools, "test");
        return out;
      },
    };
    await expect(launch("c", fewer, overtaken)).rejects.toThrow(
      "Cloudflare is away",
    );
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("names the bookmark of the earlier data when a launch went online but didn't finish", async () => {
    const put = (commit: string, domain?: string) =>
      putOnline(tools, {
        env: "live",
        content: sample({ sample: false }),
        commit,
        domain,
      });
    await put("a");
    cloudflare.refuseDomains = true;
    await expect(put("b", "example.org")).rejects.toThrow(
      "Domain refused for a test",
    );
    expect(said.at(-1)).toContain("is online");
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  // The question can wait for minutes, and another terminal can launch or go
  // back meanwhile. The yes was about what was online when it was asked.
  it("loads nothing when another version came online while the question waited", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    const online = () =>
      cloudflare.scripts.get(test)?.deployments.at(-1)?.versions[0]?.version_id;
    await launch("a", all);
    const first = online();
    await launch("b", fewer);
    const waiting: Tools = {
      ...tools,
      confirm: async () => {
        await goBack(tools, "test");
        return true;
      },
    };
    await expect(launch("c", fewer, waiting)).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("changes no database when another version came online while the question waited", async () => {
    await launch("a", sample());
    await launch("b", sample());
    let asked = false;
    const writes: string[] = [];
    const waiting: Tools = {
      ...tools,
      confirm: async () => {
        await goBack(tools, "test");
        return (asked = true);
      },
      cf: async (args, env, cwd) => {
        if (asked && /migrations|create|--sql:file/.test(args.join(" "))) {
          writes.push(args.join(" "));
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(launch("c", sample(), waiting)).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(writes).toEqual([]);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("doesn't bring back the version alone when what is online changed during that question", async () => {
    const test = "guia-la-test";
    await launch("a", sample());
    await launch("b", sample());
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    cloudflare.refuseRestores = true;
    let questions = 0;
    const waiting: Tools = {
      ...tools,
      confirm: async () => {
        if (++questions === 2) {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
        }
        return true;
      },
    };
    await expect(goBack(waiting, "test")).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(questions).toBe(2);
    expect(deployments().at(-1)?.id).toBe("other");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("undoes no restore under a version that came online during a refused return", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const first = deployments().at(-1)!;
    await launch("b", fewer);
    cloudflare.secretsChanged = true;
    // Someone else brings the older version back just after the refusal.
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        try {
          return await tools.cf(args, env, cwd);
        } catch (error) {
          if (args[1] === "deployments" && args[2] === "create") {
            deployments().push({ ...first, id: "other-return" });
          }
          throw error;
        }
      },
    };
    await expect(goBack(overtaken, "test")).rejects.toThrow(
      /what is online changed[\s\S]*bookmark [0-9a-f-]+/,
    );
    expect(deployments().at(-1)?.id).toBe("other-return");
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("never replaces a split that starts while the content loads, also with --replace-settings", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const script = cloudflare.scripts.get(test)!;
    const racing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        const out = await tools.cf(args, env, cwd);
        if (args.includes("--sql:file")) {
          script.deployments.push({
            ...script.deployments.at(-1)!,
            id: "split",
            annotations: {},
            versions: script.versions.slice(0, 2).map((v) => ({
              version_id: v.id,
              percentage: 50,
            })),
          });
        }
        return out;
      },
    };
    await expect(
      putOnline(racing, {
        env: "test",
        content: all,
        commit: "c",
        replaceSettings: true,
      }),
    ).rejects.toThrow("traffic split");
    expect(script.deployments.at(-1)?.id).toBe("split");
    expect(script.versions).toHaveLength(2);
    expect(places(test)).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("doesn't go back when what is online changed while the question waited", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const waiting: Tools = {
      ...tools,
      confirm: async () => {
        const [before, now] = deployments().slice(-2);
        deployments().push({
          ...now!,
          id: "split",
          annotations: {},
          versions: [before!, now!].map((d) => ({
            version_id: d.versions[0]!.version_id,
            percentage: 50,
          })),
        });
        return true;
      },
    };
    await expect(goBack(waiting, "test")).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(deployments().at(-1)?.id).toBe("split");
    expect(places(test)).toBe(fewer.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts no data back when it can't tell which version is online", async () => {
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    let failed = false;
    const failing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") {
          failed = true;
          throw new Error("Cloudflare is away");
        }
        if (failed && args[1] === "deployments") throw new Error("no list");
        return tools.cf(args, env, cwd);
      },
    };
    await expect(launch("b", fewer, failing)).rejects.toThrow(
      "Cloudflare is away",
    );
    expect(places("guia-la-test")).toBe(fewer.places.length);
    expect(said.at(-1)).toContain("no list");
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("undoes nothing when it can't tell whether someone saved work since", async () => {
    const all = sample();
    await launch("a", all);
    await launch("b", sample({ places: all.places.slice(2) }));
    cloudflare.secretsChanged = true;
    let refused = false;
    const failing: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (refused && args[1] === "query") throw new Error("D1 is away");
        if (args[2] === "create") refused = true;
        return tools.cf(args, env, cwd);
      },
    };
    await expect(goBack(failing, "test")).rejects.toThrow(
      /EXAMPLE_SECRET[\s\S]*older data[\s\S]*D1 is away[\s\S]*bookmark[\s\S]*with-todays-secrets/,
    );
    expect(places("guia-la-test")).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("goes back after a traffic split that was resolved", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const script = cloudflare.scripts.get(test)!;
    const [a, b] = script.versions.map((v) => v.id);
    const deployment = (id: string, versions: [string, number][]) => ({
      id,
      created_on: "2026-12-27T10:00:00Z",
      author_email: "owner@example.org",
      source: "dash",
      strategy: "percentage" as const,
      annotations: {},
      versions: versions.map(([version_id, percentage]) => ({
        version_id,
        percentage,
      })),
    });
    script.deployments.push(
      deployment("split", [
        [a!, 50],
        [b!, 50],
      ]),
      deployment("resolved", [[b!, 100]]),
    );
    await goBack(tools, "test");
    expect(script.deployments.at(-1)?.versions[0]?.version_id).toBe(a);
    expect(places(test)).toBe(all.places.length);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("sends every change to the account it showed, wherever a cf child looks first", async () => {
    const shown = cloudflare.accounts[0]!.id;
    const stray = "f".repeat(32);
    // Left alone, a cf child takes the account from a .env file in its
    // working directory, from cloudflare.config.ts, or from the profile
    // (cf 1.4.0). Stand in for one that lands on another account unless the
    // launch hands it the account it showed the owner.
    const unbound: string[] = [];
    const elsewhere: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] !== "auth" && env?.CLOUDFLARE_ACCOUNT_ID === undefined) {
          unbound.push(args.slice(0, 3).join(" "));
        }
        return tools.cf(args, { CLOUDFLARE_ACCOUNT_ID: stray, ...env }, cwd);
      },
    };
    await launch("a", sample(), elsewhere);
    await launch("b", sample(), elsewhere);
    await goBack(elsewhere, "test");

    expect(cloudflare.writes.length).toBeGreaterThan(0);
    expect(
      cloudflare.writes.filter((w) => !w.includes(`/accounts/${shown}/`)),
    ).toEqual([]);
    expect(unbound).toEqual([]);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("goes back between single-version deployments despite an older traffic split", async () => {
    const deployedBodies: string[] = [];
    const history: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (
          args[0] === "workers" &&
          args[1] === "deployments" &&
          args[2] === "list"
        ) {
          return JSON.stringify({
            deployments: [
              {
                created_on: "2026-12-27T11:00:00Z",
                versions: [{ version_id: "c", percentage: 100 }],
              },
              {
                created_on: "2026-12-27T10:00:00Z",
                versions: [{ version_id: "b", percentage: 100 }],
              },
              {
                created_on: "2026-12-27T09:00:00Z",
                versions: [
                  { version_id: "a", percentage: 50 },
                  { version_id: "b", percentage: 50 },
                ],
              },
            ],
          });
        }
        if (
          args[0] === "workers" &&
          args[1] === "versions" &&
          args[2] === "list"
        ) {
          return JSON.stringify({
            items: [
              { id: "c", created_on: "2026-12-27T11:00:00Z" },
              { id: "b", created_on: "2026-12-27T10:00:00Z" },
              { id: "a", created_on: "2026-12-27T09:00:00Z" },
            ],
          });
        }
        if (
          args[0] === "workers" &&
          args[1] === "deployments" &&
          args[2] === "create"
        ) {
          const bodyIndex = args.indexOf("--body");
          deployedBodies.push(args[bodyIndex + 1] ?? "");
          return JSON.stringify({ id: "rolled-back" });
        }
        return tools.cf(args, env, cwd);
      },
    };
    await goBack(history, "test");
    expect(deployedBodies).toHaveLength(1);
    expect(JSON.parse(deployedBodies[0]!)).toMatchObject({
      strategy: "percentage",
      versions: [{ version_id: "b", percentage: 100 }],
    });
  });

  it("refuses to go back when the previous deployment has a traffic split", async () => {
    const splitPrev: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (
          args[0] === "workers" &&
          args[1] === "deployments" &&
          args[2] === "list"
        ) {
          return JSON.stringify({
            deployments: [
              {
                created_on: "2026-12-27T11:00:00Z",
                versions: [{ version_id: "c", percentage: 100 }],
              },
              {
                created_on: "2026-12-27T10:00:00Z",
                versions: [
                  { version_id: "a", percentage: 50 },
                  { version_id: "b", percentage: 50 },
                ],
              },
            ],
          });
        }
        return tools.cf(args, env, cwd);
      },
    };
    await expect(goBack(splitPrev, "test")).rejects.toThrow("traffic split");
    expect(said).toEqual([]);
  });
});

describe("fake Cloudflare bookmarks", () => {
  it("preserves AUTOINCREMENT sequence values across restore", async () => {
    const accountId = cloudflare.accounts[0]!.id;
    const base = `${cloudflare.url}/client/v4/accounts/${accountId}/d1/database`;
    const post = async (url: string, body?: unknown) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return (await response.json()) as { result: Record<string, string> };
    };
    const created = await post(base, { name: "seq-test" });
    const uuid = created.result.uuid!;
    const db = cloudflare.databases.get("seq-test")!.db;
    db.exec(
      "CREATE TABLE audit_seq (id INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT NOT NULL)",
    );
    db.exec("INSERT INTO audit_seq (note) VALUES ('one'), ('two')");
    db.exec("DELETE FROM audit_seq WHERE id = 2");
    const mark = await post(`${base}/${uuid}/time_travel/bookmark`);
    db.exec("INSERT INTO audit_seq (note) VALUES ('three')");
    await post(
      `${base}/${uuid}/time_travel/restore?bookmark=${encodeURIComponent(mark.result.bookmark!)}`,
    );
    const restored = cloudflare.databases.get("seq-test")!.db;
    restored.exec("INSERT INTO audit_seq (note) VALUES ('after-restore')");
    const inserted = restored
      .prepare("SELECT id FROM audit_seq WHERE note = 'after-restore'")
      .get() as { id: number };
    expect(inserted.id).toBe(3);
  });
});

describe("cf profile selection", () => {
  it("unsets every inherited credential so the chosen profile wins", () => {
    const vars = [
      "CLOUDFLARE_API_TOKEN",
      "CF_API_TOKEN",
      "CLOUDFLARE_API_KEY",
      "CF_API_KEY",
      "CLOUDFLARE_EMAIL",
      "CF_EMAIL",
    ];
    for (const key of vars) vi.stubEnv(key, "inherited");
    vi.stubEnv("LAUNCH_PROFILE", "");
    try {
      const env = cfEnv();
      for (const key of vars) expect(env[key]).toBeUndefined();
      expect(env.CLOUDFLARE_AUTH_PROFILE).toBe("luandro");
      expect(env.CF_SEND_TELEMETRY).toBe("false");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses when a token or .env file overrides the profile", async () => {
    const overridden: Tools = {
      ...tools,
      cf: async (args) => {
        if (args[0] === "auth" && args[1] === "whoami") {
          return JSON.stringify({
            authenticated: true,
            tokenValid: true,
            profile: { name: "luandro", overridden: true },
            accounts: [{ id: "a", name: "Rehearsal" }],
          });
        }
        return tools.cf(args);
      },
    };
    await expect(launch("a", sample(), overridden)).rejects.toThrow(
      "overrode the cf profile",
    );
    expect(cloudflare.databases.size).toBe(0);
  });

  it("strips inherited credentials even when a rehearsal token is injected", () => {
    const env = cfEnv({ CLOUDFLARE_API_TOKEN: "rehearsal" });
    expect(env.CLOUDFLARE_API_TOKEN).toBe("rehearsal");
    expect(env.CF_API_TOKEN).toBeUndefined();
    expect(env.CLOUDFLARE_API_KEY).toBeUndefined();
  });

  it("shows a whoami that failed as it is, instead of calling it signed out", async () => {
    const broken: Tools = {
      ...tools,
      cf: async (args) => {
        if (args[0] === "auth" && args[1] === "whoami") {
          // Signed out, cf answers with JSON. This is Cloudflare failing.
          throw new Error(
            "cf auth whoami failed:\nCloudflare is down (HTTP 500)",
          );
        }
        return tools.cf(args);
      },
    };
    await expect(launch("a", sample(), broken)).rejects.toThrow(
      "Cloudflare is down (HTTP 500)",
    );
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
  });

  it("says the sign-in could not be verified when cf could not reach Cloudflare", async () => {
    const unverified: Tools = {
      ...tools,
      cf: async (args) => {
        if (args[0] === "auth" && args[1] === "whoami") {
          return JSON.stringify({
            authenticated: true,
            tokenValid: null,
            profile: { name: "luandro", overridden: false },
            accounts: [],
          });
        }
        return tools.cf(args);
      },
    };
    await expect(launch("a", sample(), unverified)).rejects.toThrow(
      "could not verify",
    );
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
  });

  it("says cf could not run, not that the owner is signed out, when cf is missing", async () => {
    vi.stubEnv("LAUNCH_CF_BIN", join(scratch, "no-such-cf"));
    try {
      await expect(launch("a")).rejects.toThrow(
        /could not run[\s\S]*pnpm install --frozen-lockfile/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
  });
});
