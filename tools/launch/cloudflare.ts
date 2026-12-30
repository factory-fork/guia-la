// Everything the launch commands ask of the owner's Cloudflare account, in
// the owner's own words: put a version online, and go back to the one before.
// The `cf` CLI does the work, signed in with the owner's profile; nothing here
// holds a token.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { contentSql, editedSql } from "./content-sql.ts";
import { prepareSite } from "./site.ts";
import {
  buildRoot,
  nameFor,
  repoRoot,
  type LaunchEnv,
} from "./worker-config.ts";
import type { RunCf } from "./cf.ts";
import { writeCfConfig } from "./worker-config.ts";

export type OnlineEnv = Exclude<LaunchEnv, "local">;

export interface Tools {
  cf: RunCf;
  say(line: string): void;
  /** Ask the owner a yes-or-no question. */
  confirm(question: string): Promise<boolean>;
  /** Export the site for this environment and return its directory. */
  buildSite(env: OnlineEnv): string;
  /** Look at the site as a visitor would; throws with what is wrong. */
  checkSite(
    origin: string,
    expected: { commit: string; content: CheckedContent },
  ): Promise<void>;
  now(): Date;
  /** Where generated files go. */
  root?: string;
}

/** The owner said no, or something needs the owner first. */
export class Stopped extends Error {}

interface Deployment {
  created_on: string;
  versions: { version_id: string }[];
}
interface Version {
  id: string;
  created_on: string;
  annotations?: Record<string, string>;
}

/** An account the sign-in reaches. */
interface Account {
  id: string;
  name: string;
}

const DATA_MARK = /data-before:([0-9a-f-]+)/;

async function json<T>(tools: Tools, args: string[], cwd?: string): Promise<T> {
  return JSON.parse(await tools.cf(args, undefined, cwd)) as T;
}

/** The signed-in account, or a plain instruction on how to sign in. */
async function account(tools: Tools): Promise<Account> {
  // Nothing is caught here. Signed out, cf answers with JSON
  // (`authenticated: false`); a whoami that fails is another problem, and
  // calling it "not signed in" sends the owner to the wrong command.
  const who = await json<{
    authenticated: boolean;
    tokenValid?: boolean | null;
    accounts?: Account[];
    profile?: { name: string; overridden?: boolean };
    error?: string;
  }>(tools, ["auth", "whoami", "--json"]);
  if (who.profile?.overridden) {
    throw new Stopped(
      `An API token in the environment or a .env file overrode the cf profile "${who.profile.name}". ` +
        "Remove CLOUDFLARE_API_TOKEN / CF_API_TOKEN from the shell and .env files, then run the command again.",
    );
  }
  if (!who.authenticated || who.tokenValid === false) {
    throw new Stopped(
      "You're not signed in to Cloudflare. Run: pnpm launch:login",
    );
  }
  const accounts = who.accounts ?? [];
  if (who.tokenValid === null && accounts.length === 0) {
    throw new Stopped(
      "cf could not verify your Cloudflare sign-in. Check your connection and run the command again. If it keeps failing, run: pnpm launch:login",
    );
  }
  const chosen = process.env.CLOUDFLARE_ACCOUNT_ID;
  const [first] = accounts;
  if (chosen !== undefined) {
    const found = accounts.find((a) => a.id === chosen);
    if (found === undefined) {
      throw new Stopped(
        `CLOUDFLARE_ACCOUNT_ID=${chosen} is not in the accounts of this cf profile:\n` +
          accounts
            .map((a) => `  CLOUDFLARE_ACCOUNT_ID=${a.id}   (${a.name})`)
            .join("\n"),
      );
    }
    return found;
  }
  if (accounts.length > 1) {
    throw new Stopped(
      "Your sign-in reaches more than one Cloudflare account. Pick one and run the command again with its id:\n" +
        accounts
          .map((a) => `  CLOUDFLARE_ACCOUNT_ID=${a.id}   (${a.name})`)
          .join("\n"),
    );
  }
  if (first === undefined) {
    throw new Stopped("Your sign-in reaches no Cloudflare account.");
  }
  return first;
}

/**
 * `tools` again, with every cf child sent to one account. Left alone, a cf
 * child takes the account from a .env file in its working directory, from
 * cloudflare.config.ts or from the profile, which may be another account
 * than the one the owner just saw. cf 1.4.0 reads CLOUDFLARE_ACCOUNT_ID
 * before any of those, and an inherited value is replaced here.
 */
function boundTo(tools: Tools, validated: Account): Tools {
  const { cf } = tools;
  return {
    ...tools,
    cf: (args, env, cwd) =>
      cf(args, { ...env, CLOUDFLARE_ACCOUNT_ID: validated.id }, cwd),
  };
}

/** The ids of the named databases, without creating anything. */
async function databaseIds(
  tools: Tools,
  names: string[],
): Promise<Map<string, string>> {
  const list = async () =>
    new Map(
      (await json<{ name: string; uuid: string }[]>(tools, ["d1", "list"])).map(
        (db) => [db.name, db.uuid],
      ),
    );
  const found = await list();
  for (const name of names) {
    if (!found.has(name)) throw new Error(`the database ${name} is missing`);
  }
  return found;
}

/** The ids of the named databases, creating the missing ones. */
async function databases(
  tools: Tools,
  names: string[],
): Promise<Map<string, string>> {
  const list = async () =>
    new Map(
      (await json<{ name: string; uuid: string }[]>(tools, ["d1", "list"])).map(
        (db) => [db.name, db.uuid],
      ),
    );
  let found = await list();
  const missing = names.filter((name) => !found.has(name));
  for (const name of missing) {
    // enam: the region closest to Belém that D1 offers.
    await tools.cf([
      "d1",
      "create",
      "--name",
      name,
      "--primary-location-hint",
      "enam",
    ]);
    tools.say(`Created the database ${name}.`);
  }
  if (missing.length > 0) found = await list();
  for (const name of names) {
    if (!found.has(name)) throw new Error(`the database ${name} is missing`);
  }
  return found;
}

/** Put a database back to where it stood at a Time Travel bookmark. */
const restore = (
  tools: Tools,
  databaseId: string,
  bookmark: string,
  cwd?: string,
) =>
  json(
    tools,
    [
      "d1",
      "time-travel",
      "restore",
      databaseId,
      "--bookmark",
      bookmark,
      "--force",
    ],
    cwd,
  );

async function currentDeployments(
  tools: Tools,
  name: string,
): Promise<Deployment[]> {
  try {
    const { deployments } = await json<{ deployments: Deployment[] }>(tools, [
      "workers",
      "deployments",
      "list",
      "--worker",
      name,
    ]);
    return deployments;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/10007|does not exist/i.test(message)) return [];
    throw error;
  }
}

export interface Launch {
  env: OnlineEnv;
  content: CheckedContent;
  commit: string;
  domain?: string;
}

/** Put the site and the API online with this content. Returns the address. */
export async function putOnline(tools: Tools, launch: Launch): Promise<string> {
  const { env, content, commit, domain } = launch;
  const name = nameFor(env);
  // Refuses made-up content for the live site, before anything else happens.
  const rows = contentSql(content, env);
  const validated = await account(tools);
  // From here on every cf child goes to that account, and to no other.
  tools = boundTo(tools, validated);
  const existing = await currentDeployments(tools, name);
  if ((existing[0]?.versions?.length ?? 0) > 1) {
    throw new Stopped(
      `The ${env} site has a traffic split between versions. Resolve the split in Cloudflare before launching, so a launch cannot overwrite the split with a 100% rollout.`,
    );
  }
  tools.say(
    [
      `This puts the ${env} site online in the Cloudflare account "${validated.name}".`,
      `  Version:  ${commit}`,
      `  Content:  ${content.sample ? "made-up samples" : "checked"}: ${content.places.length} places, ${content.boats.length} boat timetables, ${content.services.length} moto-taxi drivers with their phone numbers`,
      `  Replaces: every place, boat timetable and moto-taxi driver in the database ${name}`,
      ...(domain === undefined
        ? []
        : [
            `  Domain:   ${domain}, instead of what answers there now. Cloudflare replaces that address's DNS record.`,
          ]),
      "It stays on the free plan.",
    ].join("\n"),
  );
  if (!(await tools.confirm("Go on?"))) {
    throw new Stopped("Stopped. Nothing changed on Cloudflare.");
  }

  // Everything that can fail on this computer comes first.
  const root = join(tools.root ?? buildRoot, env);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const siteDir = join(root, "site");
  prepareSite(tools.buildSite(env), siteDir, env);
  const sql = join(root, "content.sql");

  // Both databases from the start, so the live one is ready to be loaded.
  const ids = await databases(tools, [nameFor("test"), nameFor("live")]);
  const dbId = ids.get(name) ?? "";
  const configDir = writeCfConfig(
    {
      env,
      siteDir,
      databaseId: dbId,
      build: { commit, builtAt: tools.now().toISOString() },
      domain,
    },
    join(root, "cf"),
  );

  await tools.cf(
    [
      "d1",
      "migrations",
      "apply",
      dbId,
      "--dir",
      join(repoRoot, "packages/db/drizzle"),
    ],
    undefined,
    configDir,
  );
  // Keep additive migrations when restoring the previous content. The current
  // Worker still reads this schema until its rollback succeeds.
  const { bookmark } = await json<{ bookmark: string }>(
    tools,
    ["d1", "time-travel", "get-bookmark", dbId],
    configDir,
  );
  const stopForEditors = async () => {
    const [result] = await json<{ results: { edited: number }[] }[]>(
      tools,
      ["d1", "query", dbId, "--sql", editedSql(content.destination)],
      configDir,
    );
    if (result?.results[0]?.edited !== 0) {
      throw new Stopped(
        `Editors have worked in the database ${name}, and loading the content file would undo their changes. Nothing was loaded.`,
      );
    }
  };
  await stopForEditors();
  const report = join(root, "deploy.ndjson");
  // Whether the database holds this launch's content, and has to go back.
  let loaded = false;
  const load = async () => {
    loaded = true;
    // D1 recognizes a file it has loaded before and may skip it, so the same
    // content loaded again, as after going back, needs a file of its own.
    writeFileSync(sql, `-- Loaded ${tools.now().toISOString()}\n` + rows);
    await tools.cf(
      ["d1", "query", dbId, "--sql:file", sql],
      undefined,
      configDir,
    );
    tools.say("Loaded the content.");
  };
  try {
    await load();
    const deploy = (...flags: string[]) =>
      tools.cf(
        [
          "deploy",
          ...flags,
          "--message",
          `data-before:${bookmark} code:${commit.slice(0, 7)}`,
        ],
        { WRANGLER_OUTPUT_FILE_PATH: report },
        configDir,
      );
    try {
      // No --force: without it cf itself cancels the deploy, and changes no
      // traffic, when a split starts after the check at the top of this
      // function. Nobody can answer its prompt here.
      await deploy();
    } catch (error) {
      // cf also refuses when the Worker was last changed outside cf, which
      // may include going back. Only the owner can say that it may go on.
      if (!/because of conflicts/.test(String(error))) throw error;
      // The version online keeps its own data while the owner decides.
      await restore(tools, dbId, bookmark, configDir);
      loaded = false;
      tools.say(
        `The ${env} site's Worker was last changed outside this command: by going back, in the Cloudflare dashboard or through the API. Going on replaces any settings changed there.`,
      );
      if (!(await tools.confirm("Go on?"))) throw error;
      await stopForEditors();
      await load();
      // --force also lets cf replace a split, and the owner didn't agree to
      // that: look again after the answer, as late as possible.
      const [now] = await currentDeployments(tools, name);
      if ((now?.versions?.length ?? 0) > 1) {
        throw new Stopped(
          `A traffic split between versions of the ${env} site started during this launch. Resolve the split in Cloudflare, then launch again.`,
        );
      }
      // The refused try may have reported a deploy without an address.
      rmSync(report, { force: true });
      await deploy("--force");
    }
  } catch (error) {
    // The version online before still answers: give it back its data. Data
    // that already went back may hold an editor's work since then.
    if (loaded) await restore(tools, dbId, bookmark, configDir);
    tools.say(
      `The new version didn't go online. The ${env} site is as it was.`,
    );
    throw error;
  }
  const deployed = readFileSync(report, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; targets?: string[] })
    .find((entry) => entry.type === "deploy");
  const target =
    domain ?? deployed?.targets?.find((t) => t.includes(".workers.dev"));
  if (target === undefined) {
    throw new Error("Cloudflare gave no address for the site");
  }
  const origin = target.startsWith("https://") ? target : `https://${target}`;
  tools.say("Checking the site…");
  await tools.checkSite(origin, { commit, content });
  return origin;
}

/** Bring back the version, and the data, that were online before this one. */
export async function goBack(tools: Tools, env: OnlineEnv): Promise<void> {
  const name = nameFor(env);
  const validated = await account(tools);
  // From here on every cf child goes to that account, and to no other.
  tools = boundTo(tools, validated);
  const { deployments } = await json<{ deployments: Deployment[] }>(tools, [
    "workers",
    "deployments",
    "list",
    "--worker",
    name,
  ]);
  // `cf` lists deployments and versions newest first. Going back twice puts
  // the same current version back on top, so find what came before it first
  // went online (the last occurrence of current in the newest-first list,
  // including any split that carried it).
  const currentDeployment = deployments[0];
  if ((currentDeployment?.versions?.length ?? 0) > 1) {
    throw new Stopped(
      `The ${env} site has a traffic split between versions. Resolve the split in Cloudflare before going back, so rollback cannot send all traffic to a partial version.`,
    );
  }
  const current = currentDeployment?.versions[0]?.version_id;
  const lastCurrentIndex =
    current === undefined
      ? -1
      : deployments.findLastIndex((d) =>
          d.versions?.some((v) => v.version_id === current),
        );
  const previousIndex = lastCurrentIndex >= 0 ? lastCurrentIndex + 1 : -1;
  const previousDeployment =
    previousIndex >= 0 ? deployments[previousIndex] : undefined;
  const relevant =
    previousIndex >= 0 ? deployments.slice(0, previousIndex + 1) : deployments;
  if (relevant.some((d) => (d.versions?.length ?? 0) > 1)) {
    throw new Stopped(
      `The ${env} site has a traffic split between versions. Resolve the split in Cloudflare before going back, so rollback cannot send all traffic to a partial version.`,
    );
  }
  const previous = previousDeployment?.versions[0]?.version_id;
  if (current === undefined || previous === undefined) {
    throw new Stopped(
      `There is no earlier version of the ${env} site to go back to. docs/runbooks/launch.md says how to bring back the old cotiju.app.`,
    );
  }
  const versionList = await json<Version[] | { items: Version[] }>(tools, [
    "workers",
    "versions",
    "list",
    "--worker",
    name,
  ]);
  const versions = Array.isArray(versionList)
    ? versionList
    : (versionList.items ?? []);
  const about = (id: string) => versions.find((v) => v.id === id);
  // `cf` lists the latest ten of each. After many launches and returns
  // the list can start too late to say what came before.
  const since = (id: string) => about(id)?.created_on ?? "";
  if (!(since(previous) !== "" && since(previous) < since(current))) {
    throw new Stopped(
      `Cloudflare's list no longer shows what was online before this version of the ${env} site. Launch the version you want instead.`,
    );
  }
  const when = (id: string) =>
    about(id)?.created_on.slice(0, 16).replace("T", " ") ?? id;
  const bookmark = DATA_MARK.exec(
    about(current)?.annotations?.["workers/message"] ?? "",
  )?.[1];
  tools.say(
    [
      `This takes the ${env} site back in the Cloudflare account "${validated.name}".`,
      `Online now:  the version of ${when(current)} UTC`,
      `Going back:  to the version of ${when(previous)} UTC`,
      bookmark === undefined
        ? "The data stays as it is: this version doesn't say what it replaced."
        : `The places, boats and moto-taxi drivers in the database ${name} go back to what they were too.`,
    ].join("\n"),
  );
  if (!(await tools.confirm("Go back?"))) {
    throw new Stopped("Stopped. Nothing changed on Cloudflare.");
  }
  // The data goes first, because this step can be repeated: if either half
  // fails, the version online stays the one that says what to bring back.
  let dataIsBack = false;
  // The same restore again, and the way back to the data of the version online.
  let redo: (() => Promise<unknown>) | undefined;
  let undo: (() => Promise<unknown>) | undefined;
  if (bookmark !== undefined) {
    try {
      const ids = await databaseIds(tools, [name]);
      const id = ids.get(name) ?? "";
      const today = await json<{ bookmark: string }>(tools, [
        "d1",
        "time-travel",
        "get-bookmark",
        id,
      ]);
      redo = () => restore(tools, id, bookmark);
      await redo();
      undo = () => restore(tools, id, today.bookmark);
      dataIsBack = true;
    } catch (error) {
      tools.say(
        `The data didn't go back: ${error instanceof Error ? error.message : String(error)}\nCloudflare keeps it for 7 days on the free plan. If this version is newer than that, say no and run the same command again.`,
      );
      if (!(await tools.confirm("Bring back only the version?"))) {
        throw new Stopped("Stopped. Nothing changed on Cloudflare.");
      }
    }
  }
  const rollBack = (...flags: string[]) =>
    tools.cf([
      "workers",
      "deployments",
      "create",
      "--worker",
      name,
      ...flags,
      "--body",
      JSON.stringify({
        strategy: "percentage",
        versions: [{ version_id: previous, percentage: 100 }],
        annotations: { "workers/message": "launch:back" },
      }),
    ]);
  try {
    try {
      await rollBack();
    } catch (error) {
      // 10220: a secret changed since that version was online.
      if (!/10220|secrets have changed/i.test(String(error))) throw error;
      // The version online keeps its own data while the owner decides.
      if (dataIsBack) {
        await undo?.();
        dataIsBack = false;
      }
      tools.say(
        `A Worker secret changed since that version was online:\n${error instanceof Error ? error.message : String(error)}`,
      );
      if (!(await tools.confirm("Bring that version back anyway?"))) {
        throw new Stopped(
          `Stopped. The version and the data of the ${env} site are as they were.`,
        );
      }
      const [now] = await currentDeployments(tools, name);
      if (now?.versions.length !== 1 || now.versions[0]?.version_id !== current)
        throw new Stopped(
          `Stopped. What is online on the ${env} site changed while this command waited. Look at it in Cloudflare, then run the same command again.`,
        );
      if (undo !== undefined) {
        await redo?.();
        dataIsBack = true;
      }
      await rollBack("--bypass-deployment-checks");
    }
  } catch (error) {
    if (dataIsBack) {
      tools.say(
        "The data is back, but the version isn't. Run the same command again.",
      );
    }
    throw error;
  }
  tools.say(
    bookmark === undefined || dataIsBack
      ? "The earlier version is back online."
      : "The earlier version is back online, with today's data. Launch again to load the content you want.",
  );
}
