// What a launch or a return does when something else changes the site meanwhile.
import { describe, expect, it } from "vitest";

import { goBack, putOnline, type Tools } from "./cloudflare";
import {
  cloudflare,
  launch,
  places,
  said,
  sample,
  tools,
} from "./cloudflare-rehearsal";

describe("a launch or a return that something overtakes", () => {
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
        if (args[0] !== "deploy") return tools.cf(args, env, cwd);
        await goBack(tools, "test");
        throw new Error("Cloudflare is away");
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

  it("creates and migrates nothing when what is online changed while the launch looked for the databases", async () => {
    const test = "guia-la-test";
    await launch("a", sample());
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const commands: string[] = [];
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        commands.push(args.slice(0, 2).join(" "));
        const out = await tools.cf(args, env, cwd);
        if (args[0] === "d1" && args[1] === "list") {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
          // The live database is missing, so this launch would create it.
          return JSON.stringify(
            (JSON.parse(out) as { name: string }[]).filter(
              (db) => db.name === test,
            ),
          );
        }
        return out;
      },
    };
    await expect(launch("b", sample(), overtaken)).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(commands).toContain("d1 list");
    expect(commands).not.toContain("d1 create");
    expect(commands).not.toContain("d1 migrations");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("migrates nothing when what is online changed while the launch created a database", async () => {
    const test = "guia-la-test";
    await launch("a", sample());
    cloudflare.databases.delete("guia-la-live");
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const commands: string[] = [];
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        commands.push(args.slice(0, 2).join(" "));
        const out = await tools.cf(args, env, cwd);
        if (args[1] === "create") {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
        }
        return out;
      },
    };
    await expect(launch("b", sample(), overtaken)).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(commands).toContain("d1 create");
    expect(commands).not.toContain("d1 migrations");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("changes nothing, and asks nothing more, when it can't look again before a restore", async () => {
    await launch("a", sample());
    await launch("b", sample());
    let looked = false;
    let questions = 0;
    const commands: string[] = [];
    const away: Tools = {
      ...tools,
      confirm: async () => {
        questions += 1;
        return true;
      },
      cf: async (args, env, cwd) => {
        commands.push(args.slice(0, 3).join(" "));
        if (looked && args[1] === "deployments" && args[2] === "list") {
          looked = false;
          throw new Error("Cloudflare is away");
        }
        const out = await tools.cf(args, env, cwd);
        if (args[0] === "d1" && args[1] === "list") looked = true;
        return out;
      },
    };
    await expect(goBack(away, "test")).rejects.toThrow("Cloudflare is away");
    expect(questions).toBe(1);
    expect(commands).not.toContain("d1 time-travel restore");
    expect(commands).not.toContain("workers deployments create");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts nothing online over a return that finished while the content loaded", async () => {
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
        const out = await tools.cf(args, env, cwd);
        if (args.includes("--sql:file")) await goBack(tools, "test");
        return out;
      },
    };
    await expect(launch("c", fewer, overtaken)).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(online()).toBe(first);
    expect(places(test)).toBe(all.places.length);
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("puts no data back over a return that finished while a failed launch looked for edits", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    let failed = false;
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        if (args[0] === "deploy") {
          failed = true;
          throw new Error("Cloudflare is away");
        }
        const out = await tools.cf(args, env, cwd);
        if (failed && args.includes("--sql")) {
          failed = false;
          await goBack(tools, "test");
        }
        return out;
      },
    };
    await expect(launch("c", fewer, overtaken)).rejects.toThrow(
      "Cloudflare is away",
    );
    expect(places(test)).toBe(all.places.length);
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
    expect(said.at(-1)).not.toContain("as it was");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("replaces no version that came online while launch:back restored the data", async () => {
    const test = "guia-la-test";
    await launch("a", sample());
    await launch("b", sample());
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    const overtaken: Tools = {
      ...tools,
      cf: async (args, env, cwd) => {
        const out = await tools.cf(args, env, cwd);
        if (args.includes("restore")) {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
        }
        return out;
      },
    };
    await expect(goBack(overtaken, "test")).rejects.toThrow(
      /what is online changed[\s\S]*bookmark [0-9a-f-]+/,
    );
    expect(deployments().at(-1)?.id).toBe("other");
    expect(cloudflare.unknown).toEqual([]);
  }, 240_000);

  it("restores nothing when what is online changed while launch:back looked for the database", async () => {
    const test = "guia-la-test";
    const all = sample();
    const fewer = sample({ places: all.places.slice(2) });
    await launch("a", all);
    await launch("b", fewer);
    const deployments = () => cloudflare.scripts.get(test)!.deployments;
    let questions = 0;
    const overtaken: Tools = {
      ...tools,
      confirm: async () => ++questions > 0,
      cf: async (args, env, cwd) => {
        const out = await tools.cf(args, env, cwd);
        if (args[0] === "d1" && args[1] === "list") {
          deployments().push({
            ...deployments().at(-1)!,
            id: "other",
            versions: [{ version_id: "other-launch", percentage: 100 }],
          });
        }
        return out;
      },
    };
    await expect(goBack(overtaken, "test")).rejects.toThrow(
      "changed while this command was waiting",
    );
    expect(questions).toBe(1);
    expect(deployments().at(-1)?.id).toBe("other");
    expect(places(test)).toBe(fewer.places.length);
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
