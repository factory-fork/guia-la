// Everything the launch commands ask of the owner's Cloudflare account, in
// the owner's own words: put a version online, and go back to the one before.
// The `cf` CLI does the work, signed in with the owner's profile; nothing here
// holds a token.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import type { WeatherActivation } from "./activation.ts";
import { allEditsSql, contentSql, editedSql } from "./content-sql.ts";
import { prepareSite } from "./site.ts";
import {
  buildRoot,
  nameFor,
  repoRoot,
  weatherFor,
  type LaunchEnv,
} from "./worker-config.ts";
import type { RunCf } from "./cf.ts";
import { writeCfConfig, type WorkerSettings } from "./worker-config.ts";

export type OnlineEnv = Exclude<LaunchEnv, "local">;

/** What a launch says of the weather, one line for each activation. */
const WEATHER_LINE: Record<WeatherActivation, string> = {
  off: "  Weather:  off. Nothing asks for a forecast.",
  "open-meteo":
    "  Weather:  on. The site asks Open-Meteo for the forecast every hour.",
};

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
  id: string;
  created_on: string;
  annotations?: Record<string, string>;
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
/** The edits counted just before that bookmark. Older launches don't say. */
const EDITS_MARK = / edits:(\d+)$/;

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
  /** Runs right before each one is created, and stops it by throwing. */
  look: () => Promise<void>,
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
    await look();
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

/**
 * Put a database back to where it stood at a Time Travel bookmark. Returns the
 * bookmark of what this replaced, and says it, because that may hold work that
 * someone just saved, whatever fails or stops after this.
 */
async function restore(
  tools: Tools,
  databaseId: string,
  bookmark: string,
  cwd?: string,
): Promise<string> {
  const { previous_bookmark: replaced } = await json<{
    previous_bookmark: string;
  }>(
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
  tools.say(
    `Put the earlier data back. The data it replaced is at the Time Travel bookmark ${replaced} for 7 days on the free plan.`,
  );
  return replaced;
}

/** Every edit in the database, to compare two moments. */
async function countEdits(
  tools: Tools,
  databaseId: string,
  cwd?: string,
): Promise<number> {
  const [result] = await json<{ results: { edited: number }[] }[]>(
    tools,
    ["d1", "query", databaseId, "--sql", allEditsSql],
    cwd,
  );
  const count = result?.results[0]?.edited;
  if (count === undefined) throw new Error("D1 gave no count of edits.");
  return count;
}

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

/**
 * A yes is about what was online when the question was asked. Look again after
 * it, and stop if another launch, return or split came in between.
 */
async function refuseChange(
  tools: Tools,
  env: OnlineEnv,
  asked: string | undefined,
  /** What this command did so far. */
  sofar = "This command changed neither its version nor its content.",
): Promise<void> {
  const [now] = await currentDeployments(tools, nameFor(env));
  if (now?.id !== asked) {
    throw new Stopped(
      `What is online on the ${env} site changed while this command was waiting${(now?.versions.length ?? 0) > 1 ? ", and there is a traffic split now" : ""}. ${sofar} Run it again to see what is online now.`,
    );
  }
}

export interface Launch {
  env: OnlineEnv;
  content: CheckedContent;
  commit: string;
  domain?: string;
  /** Replace settings changed outside these commands (`--replace-settings`). */
  replaceSettings?: boolean;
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
  let before: Set<string> | undefined;
  let onlineBefore: string[] = [];
  let asked: string | undefined;
  const refuseSplit = async () => {
    const deployments = await currentDeployments(tools, name);
    const [now] = deployments;
    // Only the first look is from before the launch.
    if (before === undefined) {
      const ids = (d: Deployment) => d.versions.map((v) => v.version_id);
      before = new Set(deployments.flatMap(ids));
      onlineBefore = now ? ids(now) : [];
      asked = now?.id;
    }
    if ((now?.versions?.length ?? 0) > 1) {
      throw new Stopped(
        `The ${env} site has a traffic split between versions. Resolve the split in Cloudflare before launching, so a launch cannot overwrite the split with a 100% rollout.`,
      );
    }
  };
  await refuseSplit();
  tools.say(
    [
      `This puts the ${env} site online in the Cloudflare account "${validated.name}".`,
      `  Version:  ${commit}`,
      `  Content:  ${content.sample ? "made-up samples" : "checked"}: ${content.places.length} places, ${content.boats.length} boat timetables, ${content.services.length} moto-taxi drivers with their phone numbers`,
      `  Replaces: every place, boat timetable and moto-taxi driver in the database ${name}`,
      // The same setting as the cron this launch sends, so the owner reads
      // here that a provider is activated before saying yes (activation.ts).
      WEATHER_LINE[weatherFor(env)],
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
  // D1 recognizes a file it has loaded before and may skip it, so the same
  // content loaded again, as after going back, needs a file of its own.
  writeFileSync(sql, `-- Loaded ${tools.now().toISOString()}\n` + rows);

  const stopIfChanged = async () => {
    try {
      await refuseChange(tools, env, asked);
    } catch (error) {
      tools.say(
        `Nothing was loaded: this command left the ${env} site as it was.`,
      );
      throw error;
    }
  };
  // Both databases from the start, so the live one is ready to be loaded.
  const ids = await databases(
    tools,
    [nameFor("test"), nameFor("live")],
    stopIfChanged,
  );
  const dbId = ids.get(name) ?? "";
  const settings: WorkerSettings = {
    env,
    siteDir,
    databaseId: dbId,
    build: { commit, builtAt: tools.now().toISOString() },
    domain,
  };
  const configDir = writeCfConfig(settings, join(root, "cf"));
  await stopIfChanged();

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
  // Counted before the bookmark, never after: an edit between the two makes
  // the data at the bookmark have more edits than this, and going back then
  // keeps what it finds instead of undoing its restore over an edit.
  const editsBefore = await countEdits(tools, dbId, configDir);
  const { bookmark } = await json<{ bookmark: string }>(
    tools,
    ["d1", "time-travel", "get-bookmark", dbId],
    configDir,
  );
  const edited = async () => {
    const [result] = await json<{ results: { edited: number }[] }[]>(
      tools,
      ["d1", "query", dbId, "--sql", editedSql(content.destination)],
      configDir,
    );
    return result?.results[0]?.edited !== 0;
  };
  if (await edited()) {
    throw new Stopped(
      `Editors have worked in the database ${name}, and loading the content file would undo their changes. Nothing was loaded.`,
    );
  }
  // Again after the bookmark, so that it holds the data of the version asked
  // about.
  await stopIfChanged();
  const report = join(root, "deploy.ndjson");
  const message = `data-before:${bookmark} code:${commit.slice(0, 7)} edits:${editsBefore}`;
  try {
    await tools.cf(
      ["d1", "query", dbId, "--sql:file", sql],
      undefined,
      configDir,
    );
    tools.say("Loaded the content.");
    // Without --force, cf itself cancels the deploy, and changes no traffic,
    // when a split starts after this look: nobody can answer its prompt here.
    // Another full version, or a split with --force, it would replace.
    await refuseChange(tools, env, asked, "The new version isn't online.");
    await tools.cf(
      [
        "deploy",
        ...(launch.replaceSettings ? ["--force"] : []),
        "--message",
        message,
      ],
      { WRANGLER_OUTPUT_FILE_PATH: report },
      configDir,
    );
  } catch (error) {
    // cf connects the domain last, so it can fail with this version online.
    // The earlier data belongs under the earlier version only, so it goes back
    // only when that version is still online, and no version that wasn't there
    // before the launch.
    const keepsNewData = async (): Promise<boolean> => {
      let unsure = "";
      let isOnline = false;
      try {
        const [now] = await currentDeployments(tools, name);
        isOnline = now?.annotations?.["workers/message"] === message;
        const online = now?.versions.map((v) => v.version_id) ?? [];
        if (online.some((id) => !before?.has(id))) {
          unsure = "A version that wasn't there before this launch is online.";
        } else if (!onlineBefore.every((id) => online.includes(id))) {
          unsure = "The version from before this launch isn't online any more.";
        }
      } catch (failure) {
        unsure = failure instanceof Error ? failure.message : String(failure);
      }
      if (isOnline) {
        tools.say(
          `The new version of the ${env} site is online with the new content, but the launch didn't finish. Read the error, then run the same command again to finish it.${
            before?.size
              ? ` To return to the version from before, go back first, with: pnpm launch:back ${env}\nAfter another launch, going back only reaches this version.`
              : ""
          } The data from before is at the Time Travel bookmark ${bookmark} for 7 days on the free plan.`,
        );
      } else if (unsure) {
        tools.say(
          `Another version of the ${env} site may be online, so this command didn't put the earlier data back: the database ${name} may have the new content. The data from before is at the Time Travel bookmark ${bookmark} for 7 days on the free plan.\n${unsure}`,
        );
      }
      return isOnline || unsure !== "";
    };
    if (await keepsNewData()) throw error;
    // Putting the data back would undo work saved since the check above.
    const kept = await edited().then(
      (yes) =>
        yes &&
        `An editor saved work during this launch, so the database ${name} keeps it, with the new content.`,
      (failure: unknown) =>
        `The database ${name} may still have the new content: this command couldn't check whether an editor saved work during this launch, so it didn't put the earlier data back.\n${failure instanceof Error ? failure.message : String(failure)}\n`,
    );
    if (kept) {
      tools.say(
        `The new version didn't go online. ${kept} The data from before is at the Time Travel bookmark ${bookmark} for 7 days on the free plan.`,
      );
      throw error;
    }
    // Looking for edits took a moment, so look once more.
    if (await keepsNewData()) throw error;
    // The version online before still answers: give it back its data.
    try {
      await restore(tools, dbId, bookmark, configDir);
    } catch (failure) {
      tools.say(
        `The new version didn't go online. The database ${name} may still have the new content, because putting the earlier data back failed. The data from before is at the Time Travel bookmark ${bookmark} for 7 days on the free plan.\n${failure instanceof Error ? failure.message : String(failure)}`,
      );
      throw error;
    }
    tools.say(
      `The new version didn't go online. The ${env} site is as it was.`,
    );
    // cf also refuses a Worker last changed outside cf, which may include
    // going back. No question here: a new run checks everything again.
    if (/because of conflicts/.test(String(error))) {
      throw new Stopped(
        `${error instanceof Error ? error.message : String(error)}\n\nThe ${env} site's Worker was last changed outside this command: by going back, in the Cloudflare dashboard or through the API. To replace any settings changed there, run the same command again with --replace-settings. Don't run cf deploy --force by hand: it skips the data steps.`,
      );
    }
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
export async function goBack(
  tools: Tools,
  env: OnlineEnv,
  /** Go back even if a Worker secret changed since (`--with-todays-secrets`). */
  options: { withTodaysSecrets?: boolean } = {},
): Promise<void> {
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
  // the same current version back on top, so find when it first had all the
  // traffic, and what came before that. A split that carried it right before
  // was its own rollout; an older one, with other versions since, was not.
  const currentDeployment = deployments[0];
  if ((currentDeployment?.versions?.length ?? 0) > 1) {
    throw new Stopped(
      `The ${env} site has a traffic split between versions. Resolve the split in Cloudflare before going back, so rollback cannot send all traffic to a partial version.`,
    );
  }
  const current = currentDeployment?.versions[0]?.version_id;
  const firstFull =
    current === undefined
      ? -1
      : deployments.findLastIndex(
          (d) =>
            d.versions.length === 1 && d.versions[0]?.version_id === current,
        );
  const previousDeployment =
    firstFull < 0
      ? undefined
      : deployments
          .slice(firstFull + 1)
          .find((d) => !d.versions.some((v) => v.version_id === current));
  // The split of the current deployment is refused above, and one that was
  // resolved since doesn't matter.
  if ((previousDeployment?.versions?.length ?? 0) > 1) {
    throw new Stopped(
      `The ${env} site had a traffic split between versions before this one, so there is no single version to go back to. Launch the version you want instead.`,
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
  const message = about(current)?.annotations?.["workers/message"] ?? "";
  const bookmark = DATA_MARK.exec(message)?.[1];
  const editsThen = EDITS_MARK.exec(message)?.[1];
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
  // Said when what is online isn't what it was at the question, or can't be read.
  const changed = async (): Promise<string> => {
    try {
      const [now] = await currentDeployments(tools, name);
      return now?.id === currentDeployment?.id
        ? ""
        : "what is online changed while this command ran.";
    } catch (failure) {
      return `this command couldn't check whether what is online changed while it ran.\n${failure instanceof Error ? failure.message : String(failure)}\n`;
    }
  };
  // The data goes first, because this step can be repeated: if either half
  // fails, the version online stays the one that says what to bring back.
  let dataIsBack = false;
  let undo: (() => Promise<string>) | undefined;
  let savedSince: (() => Promise<boolean>) | undefined;
  let today = "";
  if (bookmark !== undefined) {
    // Outside the try: when one of these fails, no restore was tried, so
    // there is nothing to ask about bringing back the version alone.
    const id = (await databaseIds(tools, [name])).get(name) ?? "";
    await refuseChange(tools, env, currentDeployment?.id);
    try {
      // This restore's own way back, so it includes whatever was saved up to it.
      today = await restore(tools, id, bookmark);
      undo = () => restore(tools, id, today);
      dataIsBack = true;
      // The launch counted the edits in the data that is back now. A count
      // made here could already include an edit saved after the restore.
      savedSince = async () => {
        if (editsThen === undefined) {
          throw new Error(
            "The newer version doesn't say how many edits the older data had.",
          );
        }
        return (await countEdits(tools, id)) !== Number(editsThen);
      };
    } catch (error) {
      tools.say(
        `The data didn't go back: ${error instanceof Error ? error.message : String(error)}\nCloudflare keeps it for 7 days on the free plan. If this version is newer than that, say no and run the same command again.`,
      );
      if (!(await tools.confirm("Bring back only the version?"))) {
        throw new Stopped("Stopped. Nothing changed on Cloudflare.");
      }
    }
  }
  if (dataIsBack) {
    const why = await changed();
    if (why) {
      throw new Stopped(
        `This command didn't change which version of the ${env} site is online, because ${why} But the site now has the older data. The newer version's own data is at the Time Travel bookmark ${today} for 7 days on the free plan. Open the site to see which version is online before you run a command again.`,
      );
    }
  } else {
    await refuseChange(tools, env, currentDeployment?.id);
  }
  try {
    await tools.cf([
      "workers",
      "deployments",
      "create",
      "--worker",
      name,
      ...(options.withTodaysSecrets ? ["--bypass-deployment-checks"] : []),
      "--body",
      JSON.stringify({
        strategy: "percentage",
        versions: [{ version_id: previous, percentage: 100 }],
        annotations: { "workers/message": "launch:back" },
      }),
    ]);
  } catch (error) {
    // 10220: a secret changed since that version was online. The same command
    // would fail again, so give the version online its data back, unless that
    // would undo work that someone saved since the restore.
    if (/10220|secrets have changed/i.test(String(error))) {
      let failed = "";
      let saved = "";
      const kept = await savedSince?.().then(
        (yes) => yes && "someone saved work while this command ran.",
        (failure: unknown) =>
          `this command couldn't check whether someone saved work while it ran.\n${failure instanceof Error ? failure.message : String(failure)}\n`,
      );
      if (kept) {
        throw new Stopped(
          `${error instanceof Error ? error.message : String(error)}\n\nA Worker secret changed since that version was online, so the ${env} site stays on the newer one. But it now has the older data, because ${kept} The newer version's own data is at the Time Travel bookmark ${today} for 7 days on the free plan.\n\nIf that version works with today's secrets, run the same command again with --with-todays-secrets. That puts the older data back once more, without work saved since.`,
        );
      }
      // The newer data belongs under the newer version only.
      const why = undo ? await changed() : "";
      if (why) {
        throw new Stopped(
          `${error instanceof Error ? error.message : String(error)}\n\nA Worker secret changed since that version was online, so this command didn't bring it back. But the ${env} site now has the older data, and this command left it there, because ${why} The newer version's own data is at the Time Travel bookmark ${today} for 7 days on the free plan. Open the site to see which version is online before you run a command again.`,
        );
      }
      try {
        const undone = await undo?.();
        if (undone !== undefined) {
          saved = `\n\nIf someone saved work while this command ran, it is at the Time Travel bookmark ${undone} for 7 days on the free plan.`;
        }
      } catch (failure) {
        failed = ` But the newer version still has the older data, because putting its own data back failed. That data is at the Time Travel bookmark ${today} for 7 days on the free plan.\n${failure instanceof Error ? failure.message : String(failure)}`;
      }
      throw new Stopped(
        `${error instanceof Error ? error.message : String(error)}\n\nA Worker secret changed since that version was online, so the ${env} site stays on the newer one.${failed}\n\nIf that version works with today's secrets, run the same command again with --with-todays-secrets.${saved}`,
      );
    }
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
