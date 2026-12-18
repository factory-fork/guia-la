#!/usr/bin/env node
// Web preview per pull request (Phase 04, PR 04-2).
//
// Each same-repository pull request gets one Cloudflare Workers Preview named
// `pr-<number>` serving the static export in apps/app/dist. A push updates it
// in place; closing the PR deletes it (see .github/workflows/web-preview.yml
// and docs/pipeline/provenance.md).
//
// `previewName()`, `stamp()` and `validatePreviewUrl()` are pure (stamp only
// writes the one file it is asked to write). `deployPreview()` and
// `removePreview()` take their side effects injected (`run`, `fetch`,
// `sleep`) so every rule is testable without Wrangler or the network:
//   - deploy first re-reads the PR from the GitHub API and continues only
//     when it is open and its head is HEAD_SHA; otherwise the run is
//     obsolete and Wrangler is never called. It then runs
//     `wrangler preview --name pr-<n> --json`, accepts only an https
//     *.workers.dev root URL from its output, polls live-commit.json
//     until the preview names HEAD_SHA (a stale or unreachable preview
//     fails; the poll runs to a wall-clock deadline of about 90s, read
//     through the injected `now`, not by counting sleeps), and checks
//     /en/places/ answers 200 with a body containing `<html` before
//     claiming the preview is fresh. Smoke fetches never follow redirects:
//     any status other than 200 is not a pass. After Wrangler ran, and
//     after the smoke checks end, it reads the PR once more before
//     reporting anything: a PR closed meanwhile has its preview deleted
//     and the run fails as obsolete, a PR moved to another head fails as
//     obsolete without a delete (the newer run updates the preview), an
//     unreadable answer fails, and a Wrangler or smoke error is rethrown
//     at the same head. Wrangler's raw JSON is never printed.
//   - remove first re-reads the PR and continues only when it is closed
//     (a reopened PR is an obsolete run; Wrangler is never called). It
//     runs `wrangler preview delete`; exit 0 and the API's code 10025
//     (no such preview) are both success, any other failure throws. After
//     a real delete it reads the PR again: a PR reopened meanwhile fails
//     the job instead of ending green (code 10025 reads no further). It
//     does not poll the preview URL: a green delete does not prove the
//     URL is gone.
//   - sweep lists PRs closed in the last 14 days (GitHub API, paging until
//     updated_at leaves the window; a non-array answer throws), keeps
//     same-repository heads, and runs the same guarded remove for each.
//     After a real delete it re-reads the PR: one reopened during the
//     sweep is reported as failed. One failure does not stop the others;
//     the sweep then fails with one line per failed PR, text included.
//
// No Cloudflare token is ever read, printed or passed in argv here:
// Wrangler reads its own environment (CLOUDFLARE_API_TOKEN /
// CLOUDFLARE_ACCOUNT_ID). The GitHub token (GITHUB_TOKEN) is sent only as
// a bearer header to the GitHub API and is never printed.
//
// Usage:
//   node tools/web-preview/preview.mjs stamp <dist> <sha>
//   node tools/web-preview/preview.mjs deploy   env: PR_NUMBER, HEAD_SHA,
//        GITHUB_REPOSITORY, GITHUB_TOKEN,
//        GITHUB_OUTPUT (optional), GITHUB_STEP_SUMMARY (optional)
//   node tools/web-preview/preview.mjs remove   env: PR_NUMBER,
//        GITHUB_REPOSITORY, GITHUB_TOKEN
//   node tools/web-preview/preview.mjs sweep    env: GITHUB_REPOSITORY,
//        GITHUB_TOKEN

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** How long deploy polls before its last attempt, in ms. */
export const POLL_TIMEOUT_MS = 90_000;

/** Delay between polls, in ms. */
export const POLL_INTERVAL_MS = 3_000;

/** Timeout for every fetch (smoke checks and the GitHub API), in ms. */
export const FETCH_TIMEOUT_MS = 10_000;

/** How far back the sweep looks for closed PRs, in ms (14 days). */
export const SWEEP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/** Node's default buffer is 1 MiB; Wrangler output can exceed it. */
const MAX_RUN_OUTPUT_BYTES = 64 * 1024 * 1024;

const SHA_PATTERN = /^[0-9a-f]{40}$/;

/**
 * The preview name for a pull request: `pr-<n>`.
 *
 * Only a positive integer string is accepted. Anything else (a hostile or
 * malformed PR_NUMBER from the environment) throws rather than reaching
 * Wrangler argv.
 *
 * @param {string | number} pr
 * @returns {string}
 */
export function previewName(pr) {
  const raw =
    typeof pr === "string" ? pr : typeof pr === "number" ? String(pr) : "";
  if (!/^[1-9]\d{0,9}$/.test(raw)) {
    throw new Error(
      `web-preview: invalid pull request number ${JSON.stringify(pr)}`,
    );
  }
  return `pr-${raw}`;
}

/** Throw unless `sha` is a full lowercase-hex commit SHA. */
function requireSha(sha, name = "sha") {
  if (typeof sha !== "string" || !SHA_PATTERN.test(sha)) {
    throw new Error(
      `web-preview: ${name} must be 40 lowercase hex characters (a commit SHA)`,
    );
  }
  return sha;
}

/**
 * Stamp the export with the commit it was built from.
 *
 * Writes `<dist>/live-commit.json` as `{"commit":"<sha>"}`. The deploy step
 * polls that file on the preview URL, so a preview still serving an older
 * commit cannot pass as fresh. Throws on a bad SHA or when the export is
 * not there (no index.html).
 *
 * @param {string} dist  the export directory, e.g. apps/app/dist
 * @param {string} sha   the PR head commit, 40 lowercase hex
 * @returns {string} the path written
 */
export function stamp(dist, sha) {
  requireSha(sha);
  if (typeof dist !== "string" || dist === "") {
    throw new Error("web-preview: dist directory is not set");
  }
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(
      `web-preview: ${join(dist, "index.html")} is missing; stamp the export after building it`,
    );
  }
  const path = join(dist, "live-commit.json");
  writeFileSync(path, JSON.stringify({ commit: sha }));
  return path;
}

/**
 * Validate a preview URL returned by Wrangler.
 *
 * Only an https URL on a *.workers.dev host, with no path, query, fragment,
 * port or credentials, may be polled, printed or handed to a reviewer. A
 * URL on any other host is refused before it is fetched. Returns the base
 * URL without a trailing slash.
 *
 * @param {string} raw
 * @returns {string}
 */
export function validatePreviewUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("web-preview: invalid preview url");
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.pathname !== "/" ||
    !url.hostname.endsWith(".workers.dev")
  ) {
    throw new Error(
      "web-preview: preview url must be an https *.workers.dev root url with no path, query, port or credentials",
    );
  }
  return `https://${url.hostname}`;
}

/** The sleep used by default; tests inject their own. */
export function defaultSleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Build the environment for the Wrangler child process (pure).
 *
 * GitHub tokens (GITHUB_TOKEN and GH_TOKEN) are removed: Wrangler needs
 * only its own Cloudflare env, and no token the tool used for the GitHub
 * API should leak into a child it does not control. Metrics are turned
 * off. When `headSha` is given (deploy only), GITHUB_SHA is set to it:
 * Wrangler labels the deployment with GITHUB_SHA, and on `pull_request`
 * that variable is the merge commit, not the PR head being deployed.
 * The source object is not mutated.
 *
 * @param {Record<string, string | undefined>} [sourceEnv]
 * @param {string} [headSha]  validated deploy head SHA, deploy only
 * @returns {Record<string, string | undefined>}
 */
export function buildChildEnv(sourceEnv = process.env, headSha = undefined) {
  const env = { ...(sourceEnv ?? {}) };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  env.WRANGLER_SEND_METRICS = "false";
  if (headSha !== undefined) {
    env.GITHUB_SHA = requireSha(headSha, "HEAD_SHA");
  }
  return env;
}

/**
 * Run Wrangler and return stdout. The default runner; tests inject their own.
 *
 * Runs `pnpm exec wrangler` in this package (tools/web-preview), where the
 * pinned wrangler devDependency lives, with metrics off and GitHub tokens
 * stripped from the child env (see `buildChildEnv`). Deploy passes its
 * validated head SHA as `headSha` so the child labels the deployment
 * with the PR head, not the merge commit in GITHUB_SHA. On failure the
 * thrown error carries `stderr` (and `stdout`) properties so the caller can
 * print stderr only; Wrangler's raw stdout JSON never reaches the log
 * through this tool.
 *
 * @param {string[]} args  wrangler arguments, never a token
 * @param {string} [headSha]  deploy head SHA, deploy only
 * @returns {string} stdout
 */
export function defaultRun(args, headSha = undefined) {
  const result = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    cwd: dirname(fileURLToPath(import.meta.url)),
    encoding: "utf8",
    maxBuffer: MAX_RUN_OUTPUT_BYTES,
    env: buildChildEnv(process.env, headSha),
  });
  if (result.error) {
    const error = new Error(
      `web-preview: failed to run wrangler: ${result.error.message}`,
    );
    error.stderr = result.stderr ?? "";
    error.stdout = result.stdout ?? "";
    throw error;
  }
  if (result.status !== 0) {
    const error = new Error(
      `web-preview: wrangler ${args.join(" ")} exited ${result.status}`,
    );
    error.stderr = result.stderr ?? "";
    error.stdout = result.stdout ?? "";
    throw error;
  }
  return result.stdout ?? "";
}

/** Print a failed runner's stderr (never its raw stdout) to stderr. */
function printRunnerStderr(error) {
  const stderr =
    error?.stderr !== undefined && error?.stderr !== null
      ? String(error.stderr)
      : error instanceof Error
        ? error.message
        : String(error);
  process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
}

/** Something printable from a thrown runner error's stderr/stdout/message. */
function runnerOutput(error) {
  return [
    error?.stderr !== undefined && error?.stderr !== null
      ? String(error.stderr)
      : "",
    error?.stdout !== undefined && error?.stdout !== null
      ? String(error.stdout)
      : "",
    error instanceof Error ? error.message : String(error ?? ""),
  ].join("\n");
}

/** Read a required env value, naming it (never printing a value). */
function requireEnv(env, name) {
  const value = env?.[name];
  if (typeof value !== "string" || value === "") {
    throw new Error(`web-preview: ${name} is not set`);
  }
  return value;
}

/** Normalize a `now` value (ms number, Date, or date string) to ms. */
function toNowMs(value) {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === "number") {
    return value;
  }
  return Date.parse(String(value));
}

/**
 * Resolve the injected clock to a function returning the time in ms.
 * A function is called every time (a live wall clock); a fixed number,
 * Date or string always reads the same moment (the sweep's now);
 * otherwise the real wall clock is used.
 */
function resolveNow(deps) {
  const now = deps?.now;
  if (typeof now === "function") {
    return () => toNowMs(now());
  }
  if (now !== undefined) {
    const ms = toNowMs(now);
    return () => ms;
  }
  return () => Date.now();
}

function resolveDeps(deps) {
  return {
    run: deps?.run ?? defaultRun,
    fetch: deps?.fetch ?? globalThis.fetch,
    sleep: deps?.sleep ?? defaultSleep,
    now: resolveNow(deps),
  };
}

/** Init for the preview smoke checks: never follow a redirect, always time out. */
function smokeInit() {
  return {
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  };
}

/** Init for GitHub API reads: bearer token header (never printed), timed out. */
function apiInit(token) {
  return {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  };
}

/** The repo slug and GitHub token for API reads; names only, never values. */
function requireGithubEnv(env) {
  const repo = requireEnv(env, "GITHUB_REPOSITORY");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error(
      "web-preview: GITHUB_REPOSITORY must be an owner/repo slug",
    );
  }
  return { repo, token: requireEnv(env, "GITHUB_TOKEN") };
}

/**
 * Read one PR from the GitHub API through the injected fetch.
 *
 * An unreadable answer (transport error, non-200, non-JSON, no state)
 * throws: a run that cannot prove its PR state must not touch Wrangler.
 * The token travels only in the Authorization header.
 */
async function fetchPullRequest(repo, token, number, fetchFn) {
  const url = `https://api.github.com/repos/${repo}/pulls/${number}`;
  let response;
  try {
    response = await fetchFn(url, apiInit(token));
  } catch (error) {
    throw new Error(
      `web-preview: could not verify pull request #${number} state (obsolete run check failed): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response?.status !== 200) {
    throw new Error(
      `web-preview: could not verify pull request #${number} state (obsolete run check failed): GitHub API returned ${response?.status ?? "no response"}`,
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    throw new Error(
      `web-preview: could not verify pull request #${number} state (obsolete run check failed): unreadable GitHub API answer`,
    );
  }
  if (typeof parsed?.state !== "string" || parsed.state === "") {
    throw new Error(
      `web-preview: could not verify pull request #${number} state (obsolete run check failed): unreadable GitHub API answer`,
    );
  }
  return parsed;
}

/** Throw an obsolete-run error unless the PR is open at `sha`. */
async function assertDeployCurrent(env, number, sha, fetchFn) {
  const { repo, token } = requireGithubEnv(env);
  const pr = await fetchPullRequest(repo, token, number, fetchFn);
  if (pr.state !== "open" || pr.head?.sha !== sha) {
    throw new Error(
      `web-preview: obsolete run: pull request #${number} is ${pr.state} at ${typeof pr.head?.sha === "string" ? pr.head.sha : "an unknown head"}, expected open at ${sha}; refusing to deploy`,
    );
  }
}

/** Throw an obsolete-run error unless the PR is closed. */
async function assertRemoveCurrent(env, number, fetchFn) {
  const { repo, token } = requireGithubEnv(env);
  const pr = await fetchPullRequest(repo, token, number, fetchFn);
  if (pr.state !== "closed") {
    throw new Error(
      `web-preview: obsolete run: pull request #${number} is ${pr.state}, expected closed; refusing to delete its preview`,
    );
  }
}

/**
 * Read a PR again after its preview was really deleted.
 *
 * Returns true when the PR is open again: the reopened run needs the
 * preview this delete just removed, so the caller must report it instead
 * of counting the delete as done. Throws when the PR cannot be read.
 */
async function reopenedAfterDelete(repo, token, number, fetchFn) {
  const pr = await fetchPullRequest(repo, token, number, fetchFn);
  return pr.state === "open";
}

/** The commit named by a live-commit.json body, or undefined. */
function commitIn(body) {
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.commit === "string" ? parsed.commit : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Poll `<base>/live-commit.json` until it names `sha`.
 *
 * The deadline is wall-clock: it is start (`nowFn()`) plus
 * POLL_TIMEOUT_MS, re-read through the injected `now` after every failed
 * poll, so a slow fetch or a sleep that jumps the clock ends the poll
 * at about 90s however many sleeps happened. Sleeps stay POLL_INTERVAL_MS
 * apart. A preview that stays on another commit, returns no usable
 * body, or cannot be fetched at all fails: stale or unreachable is
 * never reported as fresh.
 */
async function pollForCommit(base, sha, fetchFn, sleepFn, nowFn) {
  const start = nowFn();
  if (!Number.isFinite(start)) {
    throw new Error("web-preview: could not read the current time");
  }
  const deadline = start + POLL_TIMEOUT_MS;
  for (;;) {
    let matches = false;
    try {
      const response = await fetchFn(`${base}/live-commit.json`, smokeInit());
      if (response?.status === 200) {
        const body = await response.text();
        matches = commitIn(body) === sha;
      }
    } catch {
      matches = false;
    }
    if (matches) {
      return;
    }
    const current = nowFn();
    if (!Number.isFinite(current)) {
      throw new Error("web-preview: could not read the current time");
    }
    if (current >= deadline) {
      throw new Error(
        `web-preview: preview at ${base} did not serve commit ${sha} within about ${POLL_TIMEOUT_MS / 1000}s (stale or unreachable)`,
      );
    }
    await sleepFn(POLL_INTERVAL_MS);
  }
}

/**
 * Throw unless `<base>/en/places/` answers 200 with an HTML body.
 *
 * The content-type header alone is not enough: the body itself must
 * contain `<html` (case-insensitive).
 */
async function checkPlacesPage(base, fetchFn) {
  let response;
  try {
    response = await fetchFn(`${base}/en/places/`, smokeInit());
  } catch (error) {
    throw new Error(
      `web-preview: places page at ${base}/en/places/ is unreachable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response?.status !== 200) {
    throw new Error(
      `web-preview: places page at ${base}/en/places/ returned ${response?.status ?? "no response"}, expected 200`,
    );
  }
  const body = typeof response.text === "function" ? await response.text() : "";
  if (!/<html/i.test(body)) {
    throw new Error(
      `web-preview: places page at ${base}/en/places/ did not return HTML (body has no <html tag)`,
    );
  }
}

/** The validated preview URL from Wrangler's JSON; never echoes the raw output. */
function previewUrlFrom(stdout) {
  let parsed;
  try {
    parsed = JSON.parse(String(stdout ?? ""));
  } catch {
    throw new Error("web-preview: wrangler preview output is not JSON");
  }
  const rawUrl = parsed?.preview?.urls?.[0];
  if (typeof rawUrl !== "string" || rawUrl === "") {
    throw new Error("web-preview: wrangler preview output has no preview url");
  }
  return validatePreviewUrl(rawUrl);
}

/** Append an earlier failure's message so it stays visible in the final one. */
function withEarlierError(message, earlier) {
  if (!earlier) {
    return message;
  }
  const detail = earlier instanceof Error ? earlier.message : String(earlier);
  return detail === "" ? message : `${message}: ${detail}`;
}

/**
 * Re-read the PR after Wrangler ran and settle the deploy against it.
 *
 * The preflight is not enough: a push or a close during the upload and the
 * smoke checks would otherwise let the run report a URL for a commit that
 * is no longer the head. Called after the smoke checks ended (or after
 * Wrangler failed) and before any output, summary or success line, with
 * the Wrangler or smoke failure, if any.
 *
 * - closed: delete this PR's preview through `removePreview` (which keeps
 *   its own closed check; code 10025 is success), then fail as obsolete.
 *   A failed delete says the preview may still be online, naming it.
 * - open at another SHA: fail as obsolete without deleting; the newer run
 *   updates the preview.
 * - unreadable: fail; never report success.
 * - open at `sha`: rethrow the earlier failure, or return for success.
 */
async function settleDeploy(env, number, sha, fetchFn, deps, earlier) {
  const { repo, token } = requireGithubEnv(env);
  let pr;
  try {
    pr = await fetchPullRequest(repo, token, number, fetchFn);
  } catch (error) {
    throw new Error(
      withEarlierError(
        error instanceof Error ? error.message : String(error),
        earlier,
      ),
    );
  }
  const name = previewName(number);
  if (pr.state === "closed") {
    try {
      await removePreview(env, deps);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        withEarlierError(
          `web-preview: pull request #${number} closed during the deploy and deleting its preview ${name} failed (${detail}); preview ${name} may still be online`,
          earlier,
        ),
      );
    }
    throw new Error(
      withEarlierError(
        `web-preview: obsolete run: pull request #${number} closed during the deploy; its preview ${name} was deleted`,
        earlier,
      ),
    );
  }
  if (pr.state !== "open") {
    throw new Error(
      withEarlierError(
        `web-preview: could not verify pull request #${number} state after the deploy: ${pr.state}`,
        earlier,
      ),
    );
  }
  if (pr.head?.sha !== sha) {
    const head =
      typeof pr.head?.sha === "string" ? pr.head.sha : "an unknown head";
    throw new Error(
      withEarlierError(
        `web-preview: obsolete run: pull request #${number} moved to ${head} while deploying ${sha}; the newer run updates its preview`,
        earlier,
      ),
    );
  }
  if (earlier) {
    throw earlier;
  }
}

/**
 * Deploy (or update) the PR's preview and prove it serves HEAD_SHA.
 *
 * Runs `wrangler preview --name pr-<n> --json`, validates the returned URL,
 * polls live-commit.json until it names HEAD_SHA, checks /en/places/, then
 * re-reads the PR (see `settleDeploy`) before writing `url=` to
 * GITHUB_OUTPUT and a short summary to GITHUB_STEP_SUMMARY. Wrangler's raw
 * JSON is never printed; on a Wrangler failure its stderr is printed and
 * this throws (after the PR is settled).
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function, now?: Function | number | Date }} [deps]
 * @returns {Promise<{ name: string, url: string, commit: string }>}
 */
export async function deployPreview(env = process.env, deps = {}) {
  const { run, fetch: fetchFn, sleep: sleepFn, now: nowFn } = resolveDeps(deps);
  const rawNumber = requireEnv(env, "PR_NUMBER");
  const name = previewName(rawNumber);
  const sha = requireSha(requireEnv(env, "HEAD_SHA"), "HEAD_SHA");

  // An old, superseded run must not overwrite the current preview: prove
  // the PR is still open at this SHA before Wrangler is called at all.
  await assertDeployCurrent(env, rawNumber, sha, fetchFn);

  let deployError = null;
  let stdout = "";
  try {
    // The second argument is the validated head SHA: the default runner
    // labels the deployment with it (GITHUB_SHA), not the merge commit.
    stdout = await run(["preview", "--name", name, "--json"], sha);
  } catch (error) {
    printRunnerStderr(error);
    deployError = new Error(
      withEarlierError("web-preview: wrangler preview failed", error),
    );
  }

  let url = "";
  if (deployError === null) {
    // Every failure from here on is settled too: the preview may be online.
    try {
      url = previewUrlFrom(stdout);
      await pollForCommit(url, sha, fetchFn, sleepFn, nowFn);
      await checkPlacesPage(url, fetchFn);
    } catch (error) {
      deployError = error;
    }
  }

  // A push or a close during the deploy must not end green for this SHA.
  await settleDeploy(env, rawNumber, sha, fetchFn, deps, deployError);

  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `url=${url}\n`);
  }
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      [
        "### Web preview",
        "",
        `Preview: ${url}`,
        `Commit: \`${sha}\``,
        "Public preview, not production.",
        "",
      ].join("\n"),
    );
  }
  process.stdout.write(`preview: ${url} commit=${sha}\n`);
  return { name, url, commit: sha };
}

/**
 * Delete the PR's preview.
 *
 * First re-reads the PR from the GitHub API: anything but closed (a
 * reopened PR, an unreadable answer) is an obsolete run and Wrangler is
 * never called. Exit 0 is success. A failure whose output carries the
 * API's code 10025 (the preview does not exist) is also success: closing
 * a PR whose preview was never deployed, or was already deleted, is not
 * an error. Any other failure prints Wrangler's stderr and throws. The
 * preview URL is never polled afterwards, so a green delete does not
 * prove the URL is gone.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function }} [deps]
 * @returns {Promise<{ name: string, deleted: boolean, alreadyGone: boolean }>}
 */
export async function removePreview(env = process.env, deps = {}) {
  const { run, fetch: fetchFn } = resolveDeps(deps);
  const rawNumber = requireEnv(env, "PR_NUMBER");
  const name = previewName(rawNumber);

  await assertRemoveCurrent(env, rawNumber, fetchFn);

  try {
    await run(["preview", "delete", "--name", name, "--skip-confirmation"]);
  } catch (error) {
    if (runnerOutput(error).includes("code: 10025")) {
      return { name, deleted: false, alreadyGone: true };
    }
    printRunnerStderr(error);
    throw new Error("web-preview: wrangler preview delete failed");
  }
  return { name, deleted: true, alreadyGone: false };
}

/**
 * Delete the PR's preview, then re-read the PR after a real delete.
 *
 * The guarded delete alone can still end green for a URL that is gone:
 * the close job reads "closed", the PR reopens and its deploy goes green,
 * and only then does the delete finish. So when `removePreview` really
 * deleted the preview (not code 10025), the PR is read again: still
 * closed is success, open fails naming the PR, and an unreadable answer
 * fails saying the preview was deleted but the PR could not be read
 * again. Recovery is the same as for the sweep: re-run all jobs of the
 * latest Web preview run.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function }} [deps]
 * @returns {Promise<{ name: string, deleted: boolean, alreadyGone: boolean }>}
 */
export async function removePreviewAndRecheck(env = process.env, deps = {}) {
  const result = await removePreview(env, deps);
  if (!result.deleted) {
    return result;
  }
  const { fetch: fetchFn } = resolveDeps(deps);
  const rawNumber = requireEnv(env, "PR_NUMBER");
  const { repo, token } = requireGithubEnv(env);
  let reopened;
  try {
    reopened = await reopenedAfterDelete(repo, token, rawNumber, fetchFn);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `web-preview: preview ${result.name} was deleted but pull request #${rawNumber} could not be read again (${detail}); re-run all jobs of its latest Web preview run`,
    );
  }
  if (reopened) {
    throw new Error(
      `web-preview: pull request #${rawNumber} reopened during the delete: re-run all jobs of its latest Web preview run`,
    );
  }
  return result;
}

/**
 * Sweep previews of PRs closed in the last 14 days. Best effort only:
 * a sweep that fails or is disabled for longer than the window can
 * leave a preview behind (manual recovery is documented in
 * docs/pipeline/provenance.md).
 *
 * GitHub runs no pull_request workflow for a PR with a merge conflict, so
 * closing such a PR would leave its preview online; this sweep is the
 * backstop. Lists closed PRs (state=closed, sort=updated,
 * direction=desc, per_page=100), follows pages until updated_at is older
 * than the window, keeps PRs whose head repo is this repo, and runs the
 * same guarded remove for each (code 10025 is success). A list answer
 * that is not a JSON array throws: unreadable must never look like
 * "no PRs". After a real delete the PR is read again; if it is open
 * again, that PR is reported as failed reopened during the sweep, so
 * its preview can be restored by re-running all jobs of its latest run.
 * One failure does not stop the others, but the sweep then throws with
 * the failure text of each failed PR kept, one line each. An unreadable
 * list throws before anything is deleted.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function, now?: Function | number | Date }} [deps]
 * @returns {Promise<{ removed: number[], alreadyGone: number[] }>}
 */
export async function sweepClosedPreviews(env = process.env, deps = {}) {
  const { fetch: fetchFn, now: nowFn } = resolveDeps(deps);
  const { repo, token } = requireGithubEnv(env);
  const nowMs = nowFn();
  if (!Number.isFinite(nowMs)) {
    throw new Error("web-preview: sweep could not read the current time");
  }
  const cutoff = nowMs - SWEEP_WINDOW_MS;

  const candidates = [];
  const seen = new Set();
  for (let page = 1; ; page += 1) {
    const url =
      `https://api.github.com/repos/${repo}/pulls` +
      `?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`;
    let response;
    try {
      response = await fetchFn(url, apiInit(token));
    } catch (error) {
      throw new Error(
        `web-preview: sweep could not list closed pull requests: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (response?.status !== 200) {
      throw new Error(
        `web-preview: sweep could not list closed pull requests: GitHub API returned ${response?.status ?? "no response"}`,
      );
    }
    let items;
    try {
      items = JSON.parse(await response.text());
    } catch {
      throw new Error(
        "web-preview: sweep could not list closed pull requests: unreadable GitHub API answer",
      );
    }
    if (!Array.isArray(items)) {
      throw new Error(
        "web-preview: sweep could not list closed pull requests: GitHub API answer is not an array",
      );
    }
    if (items.length === 0) {
      break;
    }
    let pastWindow = false;
    for (const item of items) {
      const updatedMs = Date.parse(String(item?.updated_at ?? ""));
      if (!Number.isFinite(updatedMs) || updatedMs < cutoff) {
        pastWindow = true;
        continue;
      }
      const closedMsRaw = Date.parse(String(item?.closed_at ?? ""));
      const closedMs = Number.isFinite(closedMsRaw) ? closedMsRaw : updatedMs;
      if (closedMs < cutoff || item?.state !== "closed") {
        continue;
      }
      if (item?.head?.repo?.full_name !== repo) {
        continue;
      }
      let number;
      try {
        number = previewName(item.number).slice("pr-".length);
      } catch {
        continue;
      }
      if (seen.has(number)) {
        continue;
      }
      seen.add(number);
      candidates.push(number);
    }
    if (pastWindow) {
      break;
    }
  }

  const removed = [];
  const alreadyGone = [];
  const failed = [];
  for (const number of candidates) {
    try {
      const result = await removePreview(
        { PR_NUMBER: number, GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token },
        deps,
      );
      if (result.deleted) {
        // A real delete, then the PR may have reopened in between: only
        // a still-closed PR counts as swept. An open one lost its
        // preview and must be reported, not silently counted removed.
        const reopened = await reopenedAfterDelete(
          repo,
          token,
          number,
          fetchFn,
        );
        if (reopened) {
          throw new Error(
            "reopened during the sweep: re-run its latest Web preview run",
          );
        }
      }
      (result.alreadyGone ? alreadyGone : removed).push(Number(number));
    } catch (error) {
      failed.push({
        number,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (failed.length > 0) {
    throw new Error(
      [
        "web-preview: sweep failed to delete previews for PRs:",
        ...failed.map(
          (entry) =>
            `#${entry.number}: ${String(entry.message).replace(/[\r\n]+/g, " ")}`,
        ),
      ].join("\n"),
    );
  }
  process.stdout.write(
    `sweep: deleted previews for PRs ${removed.join(", ") || "(none)"}` +
      (alreadyGone.length > 0
        ? `; already gone: ${alreadyGone.join(", ")}`
        : "") +
      "\n",
  );
  return { removed, alreadyGone };
}

/**
 * CLI entry: `stamp <dist> <sha>`, `deploy`, `remove` or `sweep` (env-driven).
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function, now?: Function | number | Date }} [deps]
 */
export async function main(argv = [], env = process.env, deps = {}) {
  const [command, ...rest] = argv;
  if (command === "stamp") {
    if (rest.length !== 2) {
      throw new Error("web-preview: usage: preview.mjs stamp <dist> <sha>");
    }
    const [dist, sha] = rest;
    const path = stamp(dist, sha);
    process.stdout.write(`stamped ${path}\n`);
    return { command, path };
  }
  if (command === "deploy") {
    return deployPreview(env, deps);
  }
  if (command === "remove") {
    return removePreviewAndRecheck(env, deps);
  }
  if (command === "sweep") {
    return sweepClosedPreviews(env, deps);
  }
  throw new Error(
    "web-preview: usage: preview.mjs stamp <dist> <sha> | deploy | remove | sweep",
  );
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    await main(process.argv.slice(2), process.env, {});
  } catch (error) {
    // Fail closed: a failed deploy or delete must not look green.
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
