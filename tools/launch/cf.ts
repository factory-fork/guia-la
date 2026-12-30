// The Cloudflare CLI (`cf`), pinned in tools/cf-cli and using the owner's
// named auth profile. Any inherited API token or legacy credential would
// override the profile, so those variables are removed from child processes.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { repoRoot } from "./worker-config.ts";

/** The profile the launch commands use; override with LAUNCH_PROFILE. */
export const launchProfile = (): string =>
  process.env.LAUNCH_PROFILE?.trim() || "luandro";

/** Credentials that take precedence over (or interfere with) cf profiles. */
export const credentialVars = [
  "CLOUDFLARE_API_TOKEN",
  "CF_API_TOKEN",
  "CLOUDFLARE_API_KEY",
  "CF_API_KEY",
  "CLOUDFLARE_EMAIL",
  "CF_EMAIL",
];

/** Remove inherited credentials from `env` in place. */
export function stripTokens(env: Record<string, string | undefined>): void {
  for (const key of credentialVars) delete env[key];
}

/** What to do when cf is not where these commands expect it. */
export const installCf =
  "Install cf with `pnpm install --frozen-lockfile` and try again.";

/** The pinned `cf` binary, or one explicitly supplied for tests. */
export function cfBinary(): string {
  if (process.env.LAUNCH_CF_BIN) return process.env.LAUNCH_CF_BIN;
  const pinned = join(repoRoot, "tools/cf-cli/node_modules/.bin/cf");
  // Never a `cf` from PATH: it need not be the version these commands were
  // tested with.
  if (!existsSync(pinned)) {
    throw new Error(
      `cf could not run: tools/cf-cli/node_modules/.bin/cf is missing. ${installCf}`,
    );
  }
  return pinned;
}

/** Environment for one `cf` child process. Inherited credentials are always removed first. */
export function cfEnv(
  extraEnv: Record<string, string> = {},
): Record<string, string> {
  const env: Record<string, string | undefined> = { ...process.env };
  stripTokens(env);
  // Only an explicit extraEnv (the rehearsal token in tests) may add a
  // credential back; inherited ones never survive.
  Object.assign(env, extraEnv);
  return {
    ...env,
    CLOUDFLARE_AUTH_PROFILE: launchProfile(),
    CF_SEND_TELEMETRY: "false",
    CF_QUIET: "1",
  } as Record<string, string>;
}

/** Runs one `cf` command and resolves with its JSON stdout. */
export type RunCf = (
  args: string[],
  extraEnv?: Record<string, string>,
  cwd?: string,
) => Promise<string>;

export const runCf: RunCf = async (args, extraEnv = {}, cwd = repoRoot) => {
  const child = spawn(cfBinary(), ["--profile", launchProfile(), ...args], {
    cwd,
    env: cfEnv(extraEnv),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
  child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
  // `once` rejects when the child cannot start at all (its "error" event).
  // That is no failure cf reports, and never a sign-in problem.
  const [code, signal] = (await once(child, "close").catch(
    (error: NodeJS.ErrnoException) => {
      throw new Error(
        `cf ${args.slice(0, 3).join(" ")} could not run (${error.message}). ${installCf}`,
      );
    },
  )) as [number | null, NodeJS.Signals | null];
  if (code !== 0) {
    if (signal !== null || (stdout === "" && stderr === "")) {
      throw new Error(
        `cf ${args.slice(0, 3).join(" ")} could not run (${signal ?? `exit ${code}`})`,
      );
    }
    throw new Error(
      `cf ${args.slice(0, 3).join(" ")} failed:\n` + (stderr + stdout).trim(),
    );
  }
  return stdout;
};
