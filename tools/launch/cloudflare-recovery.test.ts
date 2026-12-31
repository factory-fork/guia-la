// What is online, and with which data, after a step of a launch or a return
// fails, and what happens to an editor's work.
import { describe, expect, it } from "vitest";

import type { CheckedContent } from "../../packages/contracts/src/checked-content";
import { goBack, putOnline, type Tools } from "./cloudflare";
import {
  cloudflare,
  launch,
  places,
  said,
  sample,
  tools,
} from "./cloudflare-rehearsal";

describe("a launch or a return that fails", () => {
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
        if (args[0] !== "deploy") return tools.cf(args, env, cwd);
        deployments().push({
          ...deployments().at(-1)!,
          id: "other",
          versions: [{ version_id: "other-launch", percentage: 100 }],
        });
        throw new Error("Cloudflare is away");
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

  it("names the bookmark of what the database held when a first launch didn't finish", async () => {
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
    expect(said.at(-1)).toMatch(/bookmark [0-9a-f-]+/);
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
});
