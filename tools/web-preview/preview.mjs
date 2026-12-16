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
//     fails), and checks /en/places/ answers 200 HTML before claiming the
//     preview is fresh. Smoke fetches never follow redirects: any status
//     other than 200 is not a pass. Wrangler's raw JSON is never printed.
//   - remove first re-reads the PR and continues only when it is closed
//     (a reopened PR is an obsolete run; Wrangler is never called). It
//     runs `wrangler preview delete`; exit 0 and the API's code 10025
//     (no such preview) are both success, any other failure throws. It
//     does not poll the preview URL: a green delete does not prove the
//     URL is gone.
//   - sweep lists PRs closed in the last 3 days (GitHub API, paging until
//     updated_at leaves the window), keeps same-repository heads, and
//     runs the same guarded remove for each. One failure does not stop
//     the others; the sweep then fails naming the failed PR numbers.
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

/** How long deploy/remove poll for the preview to change, in ms. */
export const POLL_TIMEOUT_MS = 90_000;

/** Delay between polls, in ms. */
export const POLL_INTERVAL_MS = 3_000;

/** Timeout for every fetch (smoke checks and the GitHub API), in ms. */
export const FETCH_TIMEOUT_MS = 10_000;

/** How far back the sweep looks for closed PRs, in ms (3 days). */
export const SWEEP_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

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
 * Run Wrangler and return stdout. The default runner; tests inject their own.
 *
 * Runs `pnpm exec wrangler` in this package (tools/web-preview), where the
 * pinned wrangler devDependency lives, with metrics off. On failure the
 * thrown error carries `stderr` (and `stdout`) properties so the caller can
 * print stderr only; Wrangler's raw stdout JSON never reaches the log
 * through this tool.
 *
 * @param {string[]} args  wrangler arguments, never a token
 * @returns {string} stdout
 */
export function defaultRun(args) {
  const result = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    cwd: dirname(fileURLToPath(import.meta.url)),
    encoding: "utf8",
    maxBuffer: MAX_RUN_OUTPUT_BYTES,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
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

function resolveDeps(deps) {
  return {
    run: deps?.run ?? defaultRun,
    fetch: deps?.fetch ?? globalThis.fetch,
    sleep: deps?.sleep ?? defaultSleep,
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
 * Polls at 0s, 3s, ..., 90s (POLL_TIMEOUT_MS / POLL_INTERVAL_MS); the count
 * is driven by the injected sleep, so tests run instantly. A preview that
 * stays on another commit, returns no usable body, or cannot be fetched at
 * all fails: stale or unreachable is never reported as fresh.
 */
async function pollForCommit(base, sha, fetchFn, sleepFn) {
  let elapsed = 0;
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
    if (elapsed >= POLL_TIMEOUT_MS) {
      throw new Error(
        `web-preview: preview at ${base} did not serve commit ${sha} within ${POLL_TIMEOUT_MS / 1000}s (stale or unreachable)`,
      );
    }
    await sleepFn(POLL_INTERVAL_MS);
    elapsed += POLL_INTERVAL_MS;
  }
}

/** Throw unless `<base>/en/places/` answers 200 HTML. */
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
  const headers = response.headers;
  const contentType =
    typeof headers?.get === "function"
      ? String(headers.get("content-type") ?? "")
      : "";
  const body = typeof response.text === "function" ? await response.text() : "";
  const isHtml =
    contentType.toLowerCase().includes("text/html") ||
    /<!doctype html|<html[\s>]/i.test(body);
  if (!isHtml) {
    throw new Error(
      `web-preview: places page at ${base}/en/places/ did not return HTML`,
    );
  }
}

/**
 * Deploy (or update) the PR's preview and prove it serves HEAD_SHA.
 *
 * Runs `wrangler preview --name pr-<n> --json`, validates the returned URL,
 * polls live-commit.json until it names HEAD_SHA, checks /en/places/, then
 * writes `url=` to GITHUB_OUTPUT and a short summary to GITHUB_STEP_SUMMARY.
 * Wrangler's raw JSON is never printed; on a Wrangler failure its stderr
 * is printed and this throws.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function }} [deps]
 * @returns {Promise<{ name: string, url: string, commit: string }>}
 */
export async function deployPreview(env = process.env, deps = {}) {
  const { run, fetch: fetchFn, sleep: sleepFn } = resolveDeps(deps);
  const rawNumber = requireEnv(env, "PR_NUMBER");
  const name = previewName(rawNumber);
  const sha = requireSha(requireEnv(env, "HEAD_SHA"), "HEAD_SHA");

  // An old, superseded run must not overwrite the current preview: prove
  // the PR is still open at this SHA before Wrangler is called at all.
  await assertDeployCurrent(env, rawNumber, sha, fetchFn);

  let stdout;
  try {
    stdout = await run(["preview", "--name", name, "--json"]);
  } catch (error) {
    printRunnerStderr(error);
    throw new Error("web-preview: wrangler preview failed");
  }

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
  const url = validatePreviewUrl(rawUrl);

  await pollForCommit(url, sha, fetchFn, sleepFn);
  await checkPlacesPage(url, fetchFn);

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
 * Sweep previews of PRs closed in the last 3 days.
 *
 * GitHub runs no pull_request workflow for a PR with a merge conflict, so
 * closing such a PR would leave its preview online; this sweep is the
 * backstop. Lists closed PRs (state=closed, sort=updated,
 * direction=desc, per_page=100), follows pages until updated_at is older
 * than the window, keeps PRs whose head repo is this repo, and runs the
 * same guarded remove for each (code 10025 is success). One failure does
 * not stop the others, but the sweep then throws naming the failed PR
 * numbers. An unreadable list throws before anything is deleted.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function, now?: Function | number | Date }} [deps]
 * @returns {Promise<{ removed: number[], alreadyGone: number[] }>}
 */
export async function sweepClosedPreviews(env = process.env, deps = {}) {
  const { fetch: fetchFn } = resolveDeps(deps);
  const { repo, token } = requireGithubEnv(env);
  const nowValue =
    typeof deps?.now === "function" ? deps.now() : (deps?.now ?? Date.now());
  const nowMs =
    nowValue instanceof Date
      ? nowValue.getTime()
      : typeof nowValue === "number"
        ? nowValue
        : Date.parse(String(nowValue));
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
    if (!Array.isArray(items) || items.length === 0) {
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
      (result.alreadyGone ? alreadyGone : removed).push(Number(number));
    } catch {
      failed.push(number);
    }
  }
  if (failed.length > 0) {
    throw new Error(
      `web-preview: sweep failed to delete previews for PRs: ${failed.join(", ")}`,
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
 * CLI entry: `stamp <dist> <sha>`, `deploy`, or `remove` (env-driven).
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ run?: Function, fetch?: Function, sleep?: Function }} [deps]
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
    return removePreview(env, deps);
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
