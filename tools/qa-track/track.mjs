#!/usr/bin/env node
// Per-PR QA track classifier (QA-R1, QA-R2).
//
// Computes one track for a pull request from its changed paths:
// `ui-api`, `ui`, `api`, or `none`. If the base cannot be fetched or diffed,
// the track fails safe to `ui-api` (like the `Changed paths` step in ci.yml).
//
// Labels `qa:ui`, `qa:full` (= `ui-api`), and `qa:skip` override the computed
// track. On a PR whose paths give `ui` or `ui-api`, `qa:skip` counts only when
// the most recent `labeled` event for that label was added by a user with
// `admin` permission, verified through the GitHub issue timeline and
// collaborator permission APIs.
//
// Node built-in `node:` imports only so this tool can run safely in token
// jobs without installing workspace dependencies.
//
// Usage: node tools/qa-track/track.mjs
//   env: PR_BASE_SHA, PR_HEAD_SHA, PR_LABELS (JSON array of label names),
//        PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_OUTPUT (optional),
//        TRACKS_CONFIG (optional path to tracks.json)

import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Valid track identifiers in priority order. */
export const VALID_TRACKS = Object.freeze(["ui-api", "ui", "api", "none"]);

/** Default path to the repository's track config file. */
export const DEFAULT_TRACKS_PATH = join(here, "tracks.json");

/** Timeout for GitHub API requests, in ms. */
const FETCH_TIMEOUT_MS = 10_000;

/** Commits added on each side per step while looking for the merge base. */
const MERGE_BASE_DEEPEN_STEPS = Object.freeze([50, 200, 1000]);

/** Maximum timeline pages fetched when searching for a labeled event. */
const MAX_TIMELINE_PAGES = 10;

const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const PR_NUMBER_PATTERN = /^[1-9]\d{0,9}$/;

/**
 * Load and validate `tracks.json`.
 *
 * @param {string} [configPath]
 * @returns {{ ui: string[], api: string[], "ui-api": string[] }}
 */
export function loadTracksConfig(configPath = DEFAULT_TRACKS_PATH) {
  const parsed = JSON.parse(readFileSync(configPath, "utf8"));
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`qa-track: invalid tracks config at ${configPath}`);
  }
  const result = { ui: [], api: [], "ui-api": [] };
  for (const key of /** @type {const} */ (["ui", "api", "ui-api"])) {
    const entries = parsed[key];
    if (
      !Array.isArray(entries) ||
      !entries.every((item) => typeof item === "string" && item.trim() !== "")
    ) {
      throw new Error(
        `qa-track: tracks config "${key}" must be an array of non-empty strings`,
      );
    }
    for (const entry of entries) {
      if (!isSupportedPattern(normalizePath(entry))) {
        throw new Error(
          `qa-track: unsupported pattern "${entry}" in tracks config "${key}": use a trailing /**, a trailing *, a leading *. or an exact path`,
        );
      }
    }
    result[key] = entries.map(normalizePath);
  }
  return result;
}

function normalizePath(file) {
  return String(file).trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * The shapes `matchesPattern` understands. Anything else would only match
 * its literal text, so its paths would quietly get no track.
 *
 * @param {string} pattern
 * @returns {boolean}
 */
function isSupportedPattern(pattern) {
  const stars = (text) => (text.match(/\*/g) ?? []).length;
  if (pattern.endsWith("/**")) return stars(pattern.slice(0, -3)) === 0;
  if (pattern.startsWith("*.")) return stars(pattern.slice(1)) === 0;
  if (pattern.endsWith("*")) return stars(pattern.slice(0, -1)) === 0;
  return stars(pattern) === 0;
}

/**
 * Plain string matching (no glob dependency):
 * - trailing `/**`: directory prefix (exact dir or descendant)
 * - trailing `*`: prefix match
 * - leading `*.`: suffix match
 * - anything else: exact path match
 *
 * @param {string} file
 * @param {string} pattern
 * @returns {boolean}
 */
export function matchesPattern(file, pattern) {
  const target = normalizePath(file);
  const pat = normalizePath(pattern);
  if (target === "" || pat === "") {
    return false;
  }
  if (pat.endsWith("/**")) {
    const dir = pat.slice(0, -3);
    return target === dir || target.startsWith(`${dir}/`);
  }
  if (pat.endsWith("*")) {
    return target.startsWith(pat.slice(0, -1));
  }
  if (pat.startsWith("*.")) {
    return target.endsWith(pat.slice(1));
  }
  return target === pat;
}

function matchesAny(file, patterns) {
  return patterns.some((pattern) => matchesPattern(file, pattern));
}

/**
 * Classify a PR from changed file paths alone (QA-R1).
 * `null` means the base could not be fetched or diffed and fails safe to `ui-api`.
 *
 * @param {string[] | null} changedFiles
 * @param {{ ui: string[], api: string[], "ui-api": string[] }} [tracksConfig]
 * @returns {{ track: "ui-api" | "ui" | "api" | "none", reason: string }}
 */
export function classifyPaths(changedFiles, tracksConfig = loadTracksConfig()) {
  if (changedFiles === null) {
    return {
      track: "ui-api",
      reason:
        "changed files unavailable (cannot fetch or diff base); failing safe to ui-api",
    };
  }

  let hasUi = false;
  let hasApi = false;
  let firstShared = "";
  let firstUi = "";
  let firstApi = "";

  for (const raw of changedFiles) {
    const file = normalizePath(raw);
    if (file === "") continue;
    if (matchesAny(file, tracksConfig["ui-api"])) {
      if (!firstShared) firstShared = file;
      hasUi = true;
      hasApi = true;
      break;
    }
    if (!hasUi && matchesAny(file, tracksConfig.ui)) {
      hasUi = true;
      firstUi = file;
    }
    if (!hasApi && matchesAny(file, tracksConfig.api)) {
      hasApi = true;
      firstApi = file;
    }
  }

  if (hasUi && hasApi) {
    return {
      track: "ui-api",
      reason: firstShared
        ? `shared path changed: ${firstShared}`
        : `both ui (${firstUi}) and api (${firstApi}) paths changed`,
    };
  }
  if (hasUi) {
    return { track: "ui", reason: `ui path changed: ${firstUi}` };
  }
  if (hasApi) {
    return { track: "api", reason: `api path changed: ${firstApi}` };
  }
  return { track: "none", reason: "no ui or api path changed" };
}

/**
 * Apply label overrides on top of path classification (QA-R2).
 * Fail-safe precedence when multiple override labels are present:
 * `qa:full` > `qa:ui` > `qa:skip`.
 *
 * @param {object} input
 * @param {string[] | null} input.changedFiles
 * @param {string[]} [input.labels]
 * @param {boolean} [input.skipLabelAdminApproved]
 * @param {{ ui: string[], api: string[], "ui-api": string[] }} [input.tracksConfig]
 * @returns {{ track: "ui-api" | "ui" | "api" | "none", pathTrack: "ui-api" | "ui" | "api" | "none", reason: string }}
 */
export function classifyTrack({
  changedFiles,
  labels = [],
  skipLabelAdminApproved = false,
  tracksConfig = loadTracksConfig(),
}) {
  const pathResult = classifyPaths(changedFiles, tracksConfig);
  const labelSet = new Set(labels.map((label) => String(label).trim()));

  if (labelSet.has("qa:full")) {
    return {
      track: "ui-api",
      pathTrack: pathResult.track,
      reason: `label "qa:full" overrides path track "${pathResult.track}" to ui-api`,
    };
  }

  if (labelSet.has("qa:ui")) {
    return {
      track: "ui",
      pathTrack: pathResult.track,
      reason: `label "qa:ui" overrides path track "${pathResult.track}" to ui`,
    };
  }

  if (labelSet.has("qa:skip")) {
    const requiresAdmin =
      pathResult.track === "ui" || pathResult.track === "ui-api";
    if (!requiresAdmin) {
      return {
        track: "none",
        pathTrack: pathResult.track,
        reason: `label "qa:skip" overrides path track "${pathResult.track}" to none`,
      };
    }
    if (skipLabelAdminApproved) {
      return {
        track: "none",
        pathTrack: pathResult.track,
        reason: `label "qa:skip" added by admin overrides path track "${pathResult.track}" to none`,
      };
    }
    return {
      track: pathResult.track,
      pathTrack: pathResult.track,
      reason: `label "qa:skip" ignored on path track "${pathResult.track}" (admin labeler not verified); ${pathResult.reason}`,
    };
  }

  return {
    track: pathResult.track,
    pathTrack: pathResult.track,
    reason: pathResult.reason,
  };
}

/** Run git in the current directory: { status, stdout }. */
export function defaultGit(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
  };
}

function commitExists(git, sha) {
  if (!sha) return false;
  return git(["cat-file", "-e", `${sha}^{commit}`]).status === 0;
}

/**
 * A three-dot diff needs the true merge base of `base` and `head`. In a
 * shallow PR checkout (CI's depth-1 pattern) the history may be cut, so git
 * finds no merge base, or an older common ancestor while the true one is
 * still hidden behind the cut. A merge base is trusted only when no commit
 * between it and either tip has lost its parents to the shallow cut; until
 * then deepen both sides step by step. Returns false when that never
 * happens, which fails safe to `ui-api`.
 */
function ensureMergeBase(git, base, head) {
  const isShallow = () => {
    const result = git(["rev-parse", "--is-shallow-repository"]);
    return result.status === 0 && result.stdout.trim() === "true";
  };
  const settled = () => {
    const mergeBase = git(["merge-base", base, head]);
    if (mergeBase.status !== 0) return false;
    if (!isShallow()) return true;
    const cut = git([
      "rev-list",
      "--max-parents=0",
      base,
      head,
      "--not",
      mergeBase.stdout.trim(),
    ]);
    return cut.status === 0 && cut.stdout.trim() === "";
  };
  if (settled()) return true;
  for (const depth of MERGE_BASE_DEEPEN_STEPS) {
    if (!isShallow()) return false;
    git(["fetch", "--no-tags", `--deepen=${depth}`, "origin", base, head]);
    if (settled()) return true;
  }
  return false;
}

/**
 * Compute changed files for a PR (`base...head`) with `--no-renames`.
 * Returns `null` when the base cannot be fetched or the diff fails.
 *
 * @param {object} input
 * @param {string} [input.base]
 * @param {string} [input.head]
 * @param {(args: string[]) => { status: number, stdout: string }} [input.git]
 * @returns {string[] | null}
 */
export function prChangedFiles({ base, head, git = defaultGit }) {
  if (!base || !head) {
    return null;
  }
  for (const sha of [base, head]) {
    if (!commitExists(git, sha)) {
      git(["fetch", "--no-tags", "--depth=1", "origin", sha]);
      if (!commitExists(git, sha)) {
        return null;
      }
    }
  }
  if (!ensureMergeBase(git, base, head)) {
    return null;
  }
  const { status, stdout } = git([
    "-c",
    "core.quotePath=false",
    "diff",
    "--no-renames",
    "--name-only",
    "-z",
    `${base}...${head}`,
  ]);
  if (status !== 0) {
    return null;
  }
  return stdout.split("\0").filter((path) => path !== "");
}

function parseNextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part.trim());
    if (match) return match[1] ?? null;
  }
  return null;
}

async function fetchJson(fetchImpl, url, token) {
  const response = await fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    return { ok: false, status: response.status, data: null, response };
  }
  const data = await response.json();
  return { ok: true, status: response.status, data, response };
}

/**
 * Verify that the most recent `labeled` event for `labelName` on a PR was
 * performed by a repository collaborator with `admin` permission.
 * Never leaks `token` in any return value or error message.
 *
 * @param {object} input
 * @param {string} [input.repository]
 * @param {string | number} [input.prNumber]
 * @param {string} [input.labelName]
 * @param {string} [input.token]
 * @param {typeof globalThis.fetch} [input.fetch]
 * @returns {Promise<{ approved: boolean, actor?: string, reason: string }>}
 */
export async function verifyAdminLabeler({
  repository = "",
  prNumber = "",
  labelName = "qa:skip",
  token = "",
  fetch: fetchImpl = globalThis.fetch,
}) {
  if (!token) {
    return {
      approved: false,
      reason: "cannot verify labeler: missing GitHub token",
    };
  }
  if (!REPO_PATTERN.test(repository)) {
    return {
      approved: false,
      reason: "cannot verify labeler: invalid repository",
    };
  }
  const pr = String(prNumber);
  if (!PR_NUMBER_PATTERN.test(pr)) {
    return {
      approved: false,
      reason: "cannot verify labeler: invalid pull request number",
    };
  }

  let found = false;
  let actor = "";
  let nextUrl = `https://api.github.com/repos/${repository}/issues/${pr}/timeline?per_page=100`;
  let pages = 0;

  try {
    while (nextUrl && pages < MAX_TIMELINE_PAGES) {
      pages += 1;
      const result = await fetchJson(fetchImpl, nextUrl, token);
      if (!result.ok || !Array.isArray(result.data)) {
        return {
          approved: false,
          reason: `cannot verify labeler: timeline request returned HTTP ${result.status}`,
        };
      }
      for (const event of result.data) {
        if (
          event &&
          event.event === "labeled" &&
          event.label &&
          event.label.name === labelName
        ) {
          // The newest event decides, even when GitHub has lost its actor
          // (a removed account): an older admin's event must not count.
          found = true;
          const login = event.actor?.login;
          actor = typeof login === "string" ? login : "";
        }
      }
      nextUrl = parseNextLink(result.response.headers?.get("link"));
    }

    if (nextUrl) {
      return {
        approved: false,
        reason: "cannot verify labeler: timeline exceeded pagination limit",
      };
    }

    if (!found) {
      return {
        approved: false,
        reason: `cannot verify labeler: no labeled event found for "${labelName}"`,
      };
    }

    if (!actor) {
      return {
        approved: false,
        reason: `cannot verify labeler: the newest "${labelName}" labeled event has no actor`,
      };
    }

    const permUrl = `https://api.github.com/repos/${repository}/collaborators/${encodeURIComponent(actor)}/permission`;
    const permResult = await fetchJson(fetchImpl, permUrl, token);
    if (!permResult.ok || !permResult.data) {
      return {
        approved: false,
        actor,
        reason: `cannot verify labeler permission for ${actor}: HTTP ${permResult.status}`,
      };
    }

    const permission = permResult.data.permission;
    if (permission === "admin") {
      return {
        approved: true,
        actor,
        reason: `label "${labelName}" was added by admin ${actor}`,
      };
    }
    return {
      approved: false,
      actor,
      reason: `label "${labelName}" was added by ${actor} with permission "${String(permission ?? "none")}", not admin`,
    };
  } catch {
    return {
      approved: false,
      reason: "cannot verify labeler: GitHub API request failed",
    };
  }
}

/**
 * Resolve the effective QA track for a PR, fetching changed files if not
 * supplied and checking admin permission only when `qa:skip` would skip a
 * `ui` or `ui-api` PR.
 *
 * @param {object} input
 * @param {string[] | null} [input.changedFiles]
 * @param {string} [input.base]
 * @param {string} [input.head]
 * @param {(args: string[]) => { status: number, stdout: string }} [input.git]
 * @param {string[]} [input.labels]
 * @param {string} [input.repository]
 * @param {string | number} [input.prNumber]
 * @param {string} [input.token]
 * @param {typeof globalThis.fetch} [input.fetch]
 * @param {{ ui: string[], api: string[], "ui-api": string[] }} [input.tracksConfig]
 */
export async function resolveTrack({
  changedFiles,
  base = "",
  head = "",
  git = defaultGit,
  labels = [],
  repository = "",
  prNumber = "",
  token = "",
  fetch: fetchImpl = globalThis.fetch,
  tracksConfig = loadTracksConfig(),
}) {
  const files =
    changedFiles !== undefined
      ? changedFiles
      : prChangedFiles({ base, head, git });
  const pathResult = classifyPaths(files, tracksConfig);
  const labelSet = new Set(labels.map((label) => String(label).trim()));

  const needsAdminCheck =
    labelSet.has("qa:skip") &&
    !labelSet.has("qa:full") &&
    !labelSet.has("qa:ui") &&
    (pathResult.track === "ui" || pathResult.track === "ui-api");

  if (!needsAdminCheck) {
    return classifyTrack({
      changedFiles: files,
      labels,
      skipLabelAdminApproved: false,
      tracksConfig,
    });
  }

  const verification = await verifyAdminLabeler({
    repository,
    prNumber,
    labelName: "qa:skip",
    token,
    fetch: fetchImpl,
  });

  const result = classifyTrack({
    changedFiles: files,
    labels,
    skipLabelAdminApproved: verification.approved,
    tracksConfig,
  });

  return {
    ...result,
    reason: verification.approved
      ? verification.reason
      : `${result.reason} (${verification.reason})`,
  };
}

function parseLabels(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function main() {
  const env = process.env;
  const tracksConfig = loadTracksConfig(
    env.TRACKS_CONFIG || DEFAULT_TRACKS_PATH,
  );
  const result = await resolveTrack({
    base: env.PR_BASE_SHA ?? "",
    head: env.PR_HEAD_SHA ?? "",
    labels: parseLabels(env.PR_LABELS),
    repository: env.GITHUB_REPOSITORY ?? "",
    prNumber: env.PR_NUMBER ?? "",
    token: env.GITHUB_TOKEN ?? "",
    tracksConfig,
  });

  // JSON-escape reason so a git path with CR/LF can never inject another
  // key=value record into GITHUB_OUTPUT.
  const reason = JSON.stringify(result.reason).slice(1, -1);
  const lines = `track=${result.track}\npath_track=${result.pathTrack}\nreason=${reason}\n`;
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, lines);
  }
  process.stdout.write(lines);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  await main();
}
