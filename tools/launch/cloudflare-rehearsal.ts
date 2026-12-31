// The owner's commands, run by the real cf CLI against a stand-in for
// Cloudflare on this computer (fake-cloudflare.ts). Each test file that imports
// this has its own stand-in, so the files can run side by side: one file with
// all of these tests took most of the time CI gives the job.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

import {
  parseCheckedContent,
  type CheckedContent,
} from "../../packages/contracts/src/checked-content";
import { runCf } from "./cf";
import { putOnline, type Tools } from "./cloudflare";
import { startFakeCloudflare, type FakeCloudflare } from "./fake-cloudflare";
import { sampleContent } from "./sample-content";

export const scratch = mkdtempSync(join(tmpdir(), "launch-commands-"));
export let cloudflare: FakeCloudflare;
export let said: string[] = [];
let answers: boolean[] = [];
export let checked: string[] = [];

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
  said = [];
  answers = [];
  checked = [];
});
afterEach(() => {
  if (savedAccountId === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
  else process.env.CLOUDFLARE_ACCOUNT_ID = savedAccountId;
});

export function sample(change: Partial<CheckedContent> = {}): CheckedContent {
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  return { ...parsed.value, ...change };
}

export const tools: Tools = {
  cf: async (args, env, cwd) => {
    const output = await runCf(
      args,
      {
        ...env,
        CLOUDFLARE_API_BASE_URL: `${cloudflare.url}/client/v4`,
        CLOUDFLARE_API_TOKEN: "rehearsal",
        // Each command starts cf again. Reusing its compiled code takes about a
        // fifth off these tests, and changes nothing that cf does.
        NODE_COMPILE_CACHE: join(tmpdir(), "guia-la-cf-compile-cache"),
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

export const places = (name: string) =>
  cloudflare.databases
    .get(name)
    ?.db.prepare("SELECT slug FROM places WHERE status = 'published'")
    .all().length;
export const launch = (commit: string, content = sample(), t: Tools = tools) =>
  putOnline(t, { env: "test", content, commit });
/** What the owner types at the next questions; after these, yes. */
export const answerWith = (...next: boolean[]) => {
  answers = next;
};
