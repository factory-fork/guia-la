// pnpm launch:login — bind this clone to the owner's named `cf` profile.
// `CLOUDFLARE_API_TOKEN` overrides every profile, so it is removed from the
// child environment before `cf` reads it.
import { spawnSync } from "node:child_process";

import { cfBinary, cfEnv, installCf, launchProfile } from "./cf.ts";
import { repoRoot } from "./worker-config.ts";

const profile = launchProfile();
const env = cfEnv();
let binary: string;
try {
  binary = cfBinary();
} catch (error) {
  // The instruction the launch commands give, and no stack trace.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const list = spawnSync(binary, ["auth", "list"], { env, encoding: "utf8" });
if (list.error || list.status !== 0) {
  console.error(
    `Could not list cf profiles: ${(list.error?.message ?? (list.stderr || list.stdout || String(list.status))).trim()}\n` +
      installCf,
  );
  process.exit(1);
}
let profiles: { name: string }[];
try {
  profiles = JSON.parse(list.stdout) as { name: string }[];
} catch {
  console.error(`Could not read cf profiles: ${list.stdout.trim()}`);
  process.exit(1);
}
if (!profiles.some((p) => p.name === profile)) {
  console.error(
    `There is no cf profile "${profile}". Create it with:\n` +
      `  env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN tools/cf-cli/node_modules/.bin/cf auth create ${profile}\n` +
      "A token in a .env file has to be removed from it first: cf auth create loads .env, and the token overrides the profile.\n" +
      "Then run pnpm launch:login again.",
  );
  process.exit(1);
}
const whoami = spawnSync(
  binary,
  ["auth", "whoami", "--json", "--profile", profile],
  { env, encoding: "utf8" },
);
if (whoami.error) {
  console.error(
    `Could not check cf profile "${profile}": ${whoami.error.message}`,
  );
  process.exit(1);
}
let who: {
  authenticated?: boolean;
  tokenValid?: boolean | null;
  accounts?: unknown[];
  profile?: { name?: string; overridden?: boolean };
};
try {
  who = JSON.parse(whoami.stdout) as typeof who;
} catch {
  console.error(
    `Could not verify cf profile "${profile}". cf said:\n  ${(whoami.stderr + whoami.stdout).trim() || "nothing"}\n` +
      "If it is signed out or expired, re-authenticate it with:\n" +
      `  env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN tools/cf-cli/node_modules/.bin/cf auth create ${profile}\n` +
      "Then run pnpm launch:login again.",
  );
  process.exit(1);
}
if (who.profile?.overridden) {
  console.error(
    `An API token in the environment or a .env file overrode the cf profile "${profile}". ` +
      "Remove CLOUDFLARE_API_TOKEN / CF_API_TOKEN from the shell and .env files, then run pnpm launch:login again.",
  );
  process.exit(1);
}
if (!who.authenticated || who.tokenValid === false || whoami.status !== 0) {
  console.error(
    `The cf profile "${profile}" is signed out or expired. Re-authenticate it with:\n` +
      `  env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN tools/cf-cli/node_modules/.bin/cf auth create ${profile}\n` +
      "Then run pnpm launch:login again.",
  );
  process.exit(1);
}
// Cloudflare out of reach: cf still exits 0, with nothing it could check.
if (who.tokenValid === null && (who.accounts ?? []).length === 0) {
  console.error(
    `cf could not verify the profile "${profile}" with Cloudflare. Check your connection and run pnpm launch:login again.`,
  );
  process.exit(1);
}
const activate = spawnSync(binary, ["auth", "activate", profile, repoRoot], {
  env,
  stdio: "inherit",
});
if (activate.error || activate.status !== 0) {
  console.error(
    activate.error?.message ?? `cf auth activate failed (${activate.status})`,
  );
  process.exit(1);
}
console.log(`This clone now uses the cf profile "${profile}".`);
if (process.env.LAUNCH_PROFILE?.trim()) {
  // The launch commands name their profile; they don't read this binding.
  console.log(
    `Name it on every launch command too, for example: LAUNCH_PROFILE=${profile} pnpm launch:test`,
  );
}
