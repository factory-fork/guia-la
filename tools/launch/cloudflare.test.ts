// Launching, going back, and what each command refuses.
// What happens when a step fails: cloudflare-recovery.test.ts. When something
// else changes the site meanwhile: cloudflare-overtaken.test.ts.
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  JOBS_OFF,
  WEATHER_CRON,
  WEATHER_JOB,
} from "../../apps/api/src/ingest/cron";
import type { WeatherActivation } from "./activation";
import type { CheckedContent } from "../../packages/contracts/src/checked-content";
import { goBack, putOnline, type Tools } from "./cloudflare";
import { cfEnv } from "./cf";
import { writeCfConfig } from "./worker-config";
import {
  answerWith,
  checked,
  cloudflare,
  launch,
  places,
  said,
  sample,
  scratch,
  tools,
} from "./cloudflare-rehearsal";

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
beforeEach(() => {
  activation.weather = JOBS_OFF;
});

describe("putting a version online and going back", () => {
  it("puts no made-up content on the live site", async () => {
    await expect(
      putOnline(tools, { env: "live", content: sample(), commit: "a" }),
    ).rejects.toThrow("made-up content can't go to the live site");
    expect(said).toEqual([]);
    expect(cloudflare.databases.size).toBe(0);
  });

  it("changes nothing when the owner says no", async () => {
    answerWith(false);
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
      answerWith(false);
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
      answerWith(false);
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
    answerWith(false);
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
    answerWith(true, false);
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

  it("puts the data back when a split starts just before the deploy", async () => {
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
        if (args[0] === "deploy") {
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
        return tools.cf(args, env, cwd);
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
