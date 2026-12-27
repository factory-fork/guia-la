import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TRACKS_PATH,
  VALID_TRACKS,
  classifyPaths,
  classifyTrack,
  loadTracksConfig,
  matchesPattern,
  prChangedFiles,
  resolveTrack,
  verifyAdminLabeler,
} from "./track.mjs";

/**
 * Per-PR QA track classifier (QA-R1, QA-R2).
 *
 * Every PR event computes one track from its changed paths: `ui-api`, `ui`,
 * `api`, or `none`. Unreadable/unfetchable base fails safe to `ui-api`.
 * Labels `qa:ui`, `qa:full` (= `ui-api`), and `qa:skip` override the
 * computed track; on a PR whose paths give `ui` or `ui-api`, `qa:skip` counts
 * only when added by a user with `admin` permission, verified via the
 * issue's timeline `labeled` event and collaborator permission endpoint.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "track.mjs");

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * Env for git in a throwaway repo. Drops every GIT_* variable inherited from
 * a parent git process so pre-push hooks or outer repos are never touched.
 */
function isolatedGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function gitIn(dir: string, args: string[]): string {
  const result = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: isolatedGitEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "guia-qa-track-"));
  tempDirs.push(dir);
  gitIn(dir, ["init", "-b", "main"]);
  const top = realpathSync(gitIn(dir, ["rev-parse", "--show-toplevel"]));
  if (top !== realpathSync(dir)) {
    throw new Error(`temp repo escaped to ${top}`);
  }
  gitIn(dir, ["config", "user.email", "agent@example.com"]);
  gitIn(dir, ["config", "user.name", "Agent"]);
  return dir;
}

function commit(
  dir: string,
  files: Record<string, string>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  gitIn(dir, ["add", "-A"]);
  gitIn(dir, ["commit", "-m", message]);
  return gitIn(dir, ["rev-parse", "HEAD"]);
}

function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function makeMockFetch({
  timelinePages = [],
  permissions = {},
}: {
  timelinePages?: { body: unknown; status?: number; nextUrl?: string }[];
  permissions?: Record<string, { permission?: string; status?: number }>;
}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const timelineMatch = /\/issues\/\d+\/timeline/.test(url);
    if (timelineMatch) {
      const pageMatch = /[?&]page=(\d+)/.exec(url);
      const pageIndex = pageMatch ? Number(pageMatch[1]) - 1 : 0;
      const page = timelinePages[pageIndex];
      if (!page) {
        return jsonResponse([], 200);
      }
      const headers: Record<string, string> = {};
      if (page.nextUrl) {
        headers.link = `<${page.nextUrl}>; rel="next"`;
      }
      return jsonResponse(page.body, page.status ?? 200, headers);
    }
    const permMatch = /\/collaborators\/([^/]+)\/permission/.exec(url);
    if (permMatch) {
      const user = decodeURIComponent(permMatch[1] ?? "");
      const entry = permissions[user];
      if (!entry) {
        return jsonResponse({ message: "Not Found" }, 404);
      }
      return jsonResponse(
        { permission: entry.permission ?? "none" },
        entry.status ?? 200,
      );
    }
    return jsonResponse({ message: `unexpected url: ${url}` }, 500);
  });
}

describe("tracks.json schema and loadTracksConfig", () => {
  it("loads tools/qa-track/tracks.json with ui, api, and ui-api string arrays", () => {
    expect(VALID_TRACKS).toEqual(["ui-api", "ui", "api", "none"]);
    expect(DEFAULT_TRACKS_PATH).toMatch(/tools[\\/]qa-track[\\/]tracks\.json$/);
    const config = loadTracksConfig();
    for (const key of ["ui", "api", "ui-api"] as const) {
      expect(Array.isArray(config[key]), key).toBe(true);
      expect(config[key].length, key).toBeGreaterThan(0);
      expect(
        config[key].every((entry: unknown) => typeof entry === "string"),
      ).toBe(true);
    }
  });
});

describe("loadTracksConfig pattern shapes", () => {
  it.each(["apps/*/src/**", "apps/**/index.ts", "**/*.tsx", "a*b"])(
    "rejects %s, a shape matchesPattern does not support",
    (pattern) => {
      const dir = mkdtempSync(join(tmpdir(), "guia-qa-track-config-"));
      tempDirs.push(dir);
      const path = join(dir, "tracks.json");
      writeFileSync(
        path,
        JSON.stringify({ ui: [pattern], api: ["apps/api/**"], "ui-api": [] }),
      );
      expect(() => loadTracksConfig(path)).toThrow(/unsupported pattern/);
    },
  );

  it("accepts the four supported shapes", () => {
    const dir = mkdtempSync(join(tmpdir(), "guia-qa-track-config-"));
    tempDirs.push(dir);
    const path = join(dir, "tracks.json");
    writeFileSync(
      path,
      JSON.stringify({
        ui: ["apps/app/**", "apps/app-*", "*.tsx"],
        api: ["package.json"],
        "ui-api": [],
      }),
    );
    expect(loadTracksConfig(path).ui).toEqual([
      "apps/app/**",
      "apps/app-*",
      "*.tsx",
    ]);
  });
});

describe("matchesPattern", () => {
  it("handles /** directory prefixes, trailing *, leading *., exact paths, and normalization", () => {
    expect(matchesPattern("apps/app/src/index.tsx", "apps/app/**")).toBe(true);
    expect(matchesPattern("./apps/app/src/index.tsx", "apps/app/**")).toBe(
      true,
    );
    expect(matchesPattern("apps/app\\src\\index.tsx", "apps/app/**")).toBe(
      true,
    );
    expect(matchesPattern("apps/app", "apps/app/**")).toBe(true);
    expect(matchesPattern("apps/app-other/index.ts", "apps/app/**")).toBe(
      false,
    );
    expect(
      matchesPattern("apps/app/app.config.ts", "apps/app/app.config.*"),
    ).toBe(true);
    expect(matchesPattern("packages/db/drizzle/0001.sql", "*.sql")).toBe(true);
    expect(matchesPattern("packages/db/drizzle/0001.ts", "*.sql")).toBe(false);
    expect(matchesPattern("package.json", "package.json")).toBe(true);
    expect(matchesPattern("apps/app/package.json", "package.json")).toBe(false);
    expect(matchesPattern("", "package.json")).toBe(false);
  });
});

describe("classifyPaths (QA-R1)", () => {
  const cases: [string, string[], string][] = [
    // ui paths
    ["apps/app", ["apps/app/src/app/index.tsx"], "ui"],
    ["apps/storybook", ["apps/storybook/src/Button.stories.tsx"], "ui"],
    ["packages/ui", ["packages/ui/src/Button.tsx"], "ui"],
    ["packages/map", ["packages/map/src/Map.tsx"], "ui"],
    ["packages/widgets", ["packages/widgets/places/src/index.ts"], "ui"],
    ["packages/widget-sdk", ["packages/widget-sdk/src/index.ts"], "ui"],
    ["profiles", ["profiles/cotijuba-web.json"], "ui"],
    ["destinations", ["destinations/cotijuba/places.json"], "ui"],
    // The web preview composes the app and stamps its output with these.
    ["tools/compose", ["tools/compose/compose.mjs"], "ui"],
    ["tools/web-preview", ["tools/web-preview/preview.mjs"], "ui"],
    // api paths
    ["apps/api", ["apps/api/src/index.ts"], "api"],
    ["packages/db", ["packages/db/drizzle/0001.sql"], "api"],
    ["tools/d1-parity", ["tools/d1-parity/run.mjs"], "api"],
    ["tools/launch", ["tools/launch/local.ts"], "api"],
    // ui-api shared paths
    ["packages/core", ["packages/core/src/index.ts"], "ui-api"],
    ["packages/contracts", ["packages/contracts/src/index.ts"], "ui-api"],
    ["packages/api-client", ["packages/api-client/src/index.ts"], "ui-api"],
    ["packages/fixtures", ["packages/fixtures/src/index.ts"], "ui-api"],
    ["packages/testing", ["packages/testing/src/index.ts"], "ui-api"],
    ["package.json", ["package.json"], "ui-api"],
    ["pnpm-lock.yaml", ["pnpm-lock.yaml"], "ui-api"],
    ["pnpm-workspace.yaml", ["pnpm-workspace.yaml"], "ui-api"],
    ["tsconfig.base.json", ["tsconfig.base.json"], "ui-api"],
    [".nvmrc", [".nvmrc"], "ui-api"],
    // non-matching paths
    ["docs", ["docs/README.md"], "none"],
    ["README.md", ["README.md"], "none"],
    ["planning/decisions.md", ["planning/decisions.md"], "none"],
    ["tools/qa-track/track.mjs", ["tools/qa-track/track.mjs"], "none"],
    // mixed PRs
    ["ui + none", ["apps/app/src/app/index.tsx", "README.md"], "ui"],
    ["api + none", ["apps/api/src/index.ts", "docs/README.md"], "api"],
    [
      "ui + api",
      ["packages/ui/src/Button.tsx", "apps/api/src/index.ts"],
      "ui-api",
    ],
    ["empty changed files", [], "none"],
  ];

  it.each(cases)("%s -> %s", (_name, files, expected) => {
    expect(classifyPaths(files).track).toBe(expected);
  });

  it("fails safe to ui-api when changedFiles is null (unreadable base)", () => {
    const result = classifyPaths(null);
    expect(result.track).toBe("ui-api");
    expect(result.reason).toMatch(/unavailable|cannot|unreadable/i);
  });
});

describe("classifyTrack label overrides (QA-R2)", () => {
  it("qa:ui overrides none, api, and ui-api to ui", () => {
    expect(
      classifyTrack({ changedFiles: ["README.md"], labels: ["qa:ui"] }).track,
    ).toBe("ui");
    expect(
      classifyTrack({
        changedFiles: ["apps/api/src/index.ts"],
        labels: ["qa:ui"],
      }).track,
    ).toBe("ui");
    expect(
      classifyTrack({
        changedFiles: ["packages/core/src/index.ts"],
        labels: ["qa:ui"],
      }).track,
    ).toBe("ui");
  });

  it("qa:full overrides none, ui, and api to ui-api", () => {
    expect(
      classifyTrack({ changedFiles: ["README.md"], labels: ["qa:full"] }).track,
    ).toBe("ui-api");
    expect(
      classifyTrack({
        changedFiles: ["packages/ui/src/Button.tsx"],
        labels: ["qa:full"],
      }).track,
    ).toBe("ui-api");
    expect(
      classifyTrack({
        changedFiles: ["apps/api/src/index.ts"],
        labels: ["qa:full"],
      }).track,
    ).toBe("ui-api");
  });

  it("qa:skip gives none on none or api without requiring admin approval", () => {
    expect(
      classifyTrack({
        changedFiles: ["README.md"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: false,
      }).track,
    ).toBe("none");
    expect(
      classifyTrack({
        changedFiles: ["apps/api/src/index.ts"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: false,
      }).track,
    ).toBe("none");
  });

  it("qa:skip on ui, ui-api, or unreadable base requires admin approval", () => {
    expect(
      classifyTrack({
        changedFiles: ["packages/ui/src/Button.tsx"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: true,
      }).track,
    ).toBe("none");
    expect(
      classifyTrack({
        changedFiles: ["packages/ui/src/Button.tsx"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: false,
      }).track,
    ).toBe("ui");
    expect(
      classifyTrack({
        changedFiles: ["packages/core/src/index.ts"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: true,
      }).track,
    ).toBe("none");
    expect(
      classifyTrack({
        changedFiles: ["packages/core/src/index.ts"],
        labels: ["qa:skip"],
        skipLabelAdminApproved: false,
      }).track,
    ).toBe("ui-api");
    expect(
      classifyTrack({
        changedFiles: null,
        labels: ["qa:skip"],
        skipLabelAdminApproved: false,
      }).track,
    ).toBe("ui-api");
    expect(
      classifyTrack({
        changedFiles: null,
        labels: ["qa:skip"],
        skipLabelAdminApproved: true,
      }).track,
    ).toBe("none");
  });

  it("applies fail-safe precedence when multiple override labels are present (qa:full > qa:ui > qa:skip)", () => {
    expect(
      classifyTrack({
        changedFiles: ["README.md"],
        labels: ["qa:skip", "qa:ui", "qa:full"],
        skipLabelAdminApproved: true,
      }).track,
    ).toBe("ui-api");
    expect(
      classifyTrack({
        changedFiles: ["README.md"],
        labels: ["qa:skip", "qa:ui"],
        skipLabelAdminApproved: true,
      }).track,
    ).toBe("ui");
  });
});

describe("verifyAdminLabeler and resolveTrack (QA-R2)", () => {
  it("approves qa:skip when the most recent labeled event was added by an admin", async () => {
    const mockFetch = makeMockFetch({
      timelinePages: [
        {
          body: [
            {
              event: "labeled",
              label: { name: "qa:skip" },
              actor: { login: "alice" },
            },
          ],
        },
      ],
      permissions: { alice: { permission: "admin" } },
    });

    const check = await verifyAdminLabeler({
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "test-token-do-not-leak",
      fetch: mockFetch,
    });
    expect(check.approved).toBe(true);
    expect(check.actor).toBe("alice");

    const resolved = await resolveTrack({
      changedFiles: ["packages/ui/src/Button.tsx"],
      labels: ["qa:skip"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "test-token-do-not-leak",
      fetch: mockFetch,
    });
    expect(resolved.track).toBe("none");
    expect(resolved.pathTrack).toBe("ui");
  });

  it.each(["write", "triage", "read", "none"])(
    "rejects qa:skip when added by a user with %s permission",
    async (permission) => {
      const mockFetch = makeMockFetch({
        timelinePages: [
          {
            body: [
              {
                event: "labeled",
                label: { name: "qa:skip" },
                actor: { login: "bob" },
              },
            ],
          },
        ],
        permissions: { bob: { permission } },
      });

      const resolved = await resolveTrack({
        changedFiles: ["packages/ui/src/Button.tsx"],
        labels: ["qa:skip"],
        repository: "luandro/guia-la",
        prNumber: 42,
        token: "test-token-do-not-leak",
        fetch: mockFetch,
      });
      expect(resolved.track).toBe("ui");
      expect(resolved.pathTrack).toBe("ui");
    },
  );

  it("uses the most recent labeled event across paginated timeline responses", async () => {
    const nextUrl =
      "https://api.github.com/repos/luandro/guia-la/issues/42/timeline?per_page=100&page=2";
    const mockFetch = makeMockFetch({
      timelinePages: [
        {
          nextUrl,
          body: [
            {
              event: "labeled",
              label: { name: "qa:skip" },
              actor: { login: "alice" },
            },
          ],
        },
        {
          body: [
            {
              event: "unlabeled",
              label: { name: "qa:skip" },
              actor: { login: "bob" },
            },
            {
              event: "labeled",
              label: { name: "qa:skip" },
              actor: { login: "bob" },
            },
          ],
        },
      ],
      permissions: {
        alice: { permission: "admin" },
        bob: { permission: "write" },
      },
    });

    const resolved = await resolveTrack({
      changedFiles: ["packages/core/src/index.ts"],
      labels: ["qa:skip"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "test-token-do-not-leak",
      fetch: mockFetch,
    });
    expect(resolved.track).toBe("ui-api");
    expect(resolved.pathTrack).toBe("ui-api");
  });

  it.each([
    ["a null actor", null],
    ["an empty login", { login: "" }],
    ["no login", {}],
  ])(
    "rejects qa:skip when the newest labeled event has %s, even after an admin's older event",
    async (_name, actor) => {
      const mockFetch = makeMockFetch({
        timelinePages: [
          {
            body: [
              {
                event: "labeled",
                label: { name: "qa:skip" },
                actor: { login: "alice" },
              },
              {
                event: "unlabeled",
                label: { name: "qa:skip" },
                actor: { login: "alice" },
              },
              { event: "labeled", label: { name: "qa:skip" }, actor },
            ],
          },
        ],
        permissions: { alice: { permission: "admin" } },
      });

      const check = await verifyAdminLabeler({
        repository: "luandro/guia-la",
        prNumber: 42,
        token: "test-token-do-not-leak",
        fetch: mockFetch,
      });
      expect(check.approved).toBe(false);
      expect(check.reason).toMatch(/no actor/i);

      const resolved = await resolveTrack({
        changedFiles: ["packages/ui/src/Button.tsx"],
        labels: ["qa:skip"],
        repository: "luandro/guia-la",
        prNumber: 42,
        token: "test-token-do-not-leak",
        fetch: mockFetch,
      });
      expect(resolved.track).toBe("ui");
    },
  );

  it("fails safe (rejects qa:skip) on missing token, HTTP errors, or missing labeled event", async () => {
    const secret = "super-secret-token-value";
    const missingToken = await verifyAdminLabeler({
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "",
      fetch: makeMockFetch({}),
    });
    expect(missingToken.approved).toBe(false);

    const httpError = await verifyAdminLabeler({
      repository: "luandro/guia-la",
      prNumber: 42,
      token: secret,
      fetch: makeMockFetch({
        timelinePages: [{ body: { message: "boom" }, status: 500 }],
      }),
    });
    expect(httpError.approved).toBe(false);
    expect(JSON.stringify(httpError)).not.toContain(secret);

    const noEvent = await verifyAdminLabeler({
      repository: "luandro/guia-la",
      prNumber: 42,
      token: secret,
      fetch: makeMockFetch({
        timelinePages: [
          {
            body: [
              {
                event: "labeled",
                label: { name: "enhancement" },
                actor: { login: "alice" },
              },
            ],
          },
        ],
      }),
    });
    expect(noEvent.approved).toBe(false);
    expect(JSON.stringify(noEvent)).not.toContain(secret);

    const resolved = await resolveTrack({
      changedFiles: null,
      labels: ["qa:skip"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "",
      fetch: makeMockFetch({}),
    });
    expect(resolved.track).toBe("ui-api");
  });

  it("never calls fetch when qa:skip is absent or path track is none or api", async () => {
    const mockFetch = makeMockFetch({});

    await resolveTrack({
      changedFiles: ["packages/ui/src/Button.tsx"],
      labels: [],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "token",
      fetch: mockFetch,
    });
    await resolveTrack({
      changedFiles: ["README.md"],
      labels: ["qa:skip"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "token",
      fetch: mockFetch,
    });
    await resolveTrack({
      changedFiles: ["apps/api/src/index.ts"],
      labels: ["qa:skip"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "token",
      fetch: mockFetch,
    });
    await resolveTrack({
      changedFiles: ["packages/ui/src/Button.tsx"],
      labels: ["qa:skip", "qa:full"],
      repository: "luandro/guia-la",
      prNumber: 42,
      token: "token",
      fetch: mockFetch,
    });

    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("prChangedFiles and CLI", () => {
  it("diffs base...head with --no-renames in a real git repo and returns null for an unknown base", () => {
    const dir = tempRepo();
    const base = commit(
      dir,
      {
        "packages/ui/src/OldButton.tsx": "export const Button = () => null;\n",
        "README.md": "# demo\n",
      },
      "base",
    );
    mkdirSync(join(dir, "docs"), { recursive: true });
    gitIn(dir, ["mv", "packages/ui/src/OldButton.tsx", "docs/MovedButton.md"]);
    mkdirSync(join(dir, "apps/api/src"), { recursive: true });
    writeFileSync(join(dir, "apps/api/src/index.ts"), "export {};\n");
    gitIn(dir, ["add", "-A"]);
    gitIn(dir, ["commit", "-m", "move ui file and add api"]);
    const head = gitIn(dir, ["rev-parse", "HEAD"]);

    const git = (args: string[]) => {
      const result = spawnSync("git", args, {
        cwd: dir,
        encoding: "utf8",
        env: isolatedGitEnv(),
      });
      return { status: result.status ?? 1, stdout: result.stdout ?? "" };
    };

    const files = prChangedFiles({ base, head, git });
    expect(files).not.toBeNull();
    expect([...(files ?? [])].sort()).toEqual([
      "apps/api/src/index.ts",
      "docs/MovedButton.md",
      "packages/ui/src/OldButton.tsx",
    ]);

    const missing = prChangedFiles({
      base: "0000000000000000000000000000000000000000",
      head,
      git,
    });
    expect(missing).toBeNull();
  });

  it("finds the PR's files from a shallow PR checkout whose base moved on", () => {
    // Like CI: a depth-1 checkout, the base fetched separately, and a merge
    // base several commits back on both sides.
    const remote = tempRepo();
    gitIn(remote, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
    commit(remote, { "README.md": "# demo\n" }, "root");
    commit(remote, { "docs/a.md": "a\n" }, "fork point");
    gitIn(remote, ["checkout", "-b", "pr"]);
    commit(remote, { "packages/ui/src/Button.tsx": "export {};\n" }, "ui 1");
    const head = commit(
      remote,
      { "packages/ui/src/Card.tsx": "export {};\n" },
      "ui 2",
    );
    gitIn(remote, ["checkout", "main"]);
    commit(remote, { "apps/api/src/one.ts": "export {};\n" }, "main 1");
    const base = commit(
      remote,
      { "apps/api/src/two.ts": "export {};\n" },
      "main 2",
    );

    const cloneParent = mkdtempSync(join(tmpdir(), "guia-qa-track-clone-"));
    tempDirs.push(cloneParent);
    for (const branch of ["pr", "main"]) {
      const clone = join(cloneParent, branch);
      const result = spawnSync(
        "git",
        [
          "clone",
          "--quiet",
          "--depth=1",
          "--no-tags",
          "--branch",
          branch,
          `file://${remote}`,
          clone,
        ],
        { encoding: "utf8", env: isolatedGitEnv() },
      );
      expect(result.status, result.stderr).toBe(0);
      const git = (args: string[]) => {
        const run = spawnSync("git", args, {
          cwd: clone,
          encoding: "utf8",
          env: isolatedGitEnv(),
        });
        return { status: run.status ?? 1, stdout: run.stdout ?? "" };
      };
      const files = prChangedFiles({ base, head, git });
      expect([...(files ?? [])].sort()).toEqual([
        "packages/ui/src/Button.tsx",
        "packages/ui/src/Card.tsx",
      ]);
    }
  });

  it("does not trust an older common ancestor while the true merge base is still hidden", () => {
    // main: root - A - M - m1..m4 - merge(side) = base, side: A - s1.
    // pr:   M - H1, where M deleted ui.tsx and H1 adds it back unchanged.
    // With depth 3 on both sides git sees A as the merge base, and the
    // A...H1 diff hides the ui.tsx change.
    const remote = tempRepo();
    gitIn(remote, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
    commit(remote, { "README.md": "# demo\n" }, "root");
    commit(remote, { "packages/ui/src/ui.tsx": "export const Ui = 1;\n" }, "A");
    gitIn(remote, ["branch", "side"]);
    gitIn(remote, ["rm", "-q", "packages/ui/src/ui.tsx"]);
    gitIn(remote, ["commit", "-m", "M"]);
    gitIn(remote, ["branch", "pr"]);
    for (const n of [1, 2, 3, 4]) {
      commit(remote, { [`docs/m${n}.md`]: `${n}\n` }, `m${n}`);
    }
    gitIn(remote, ["checkout", "side"]);
    commit(remote, { "docs/side.md": "s\n" }, "s1");
    gitIn(remote, ["checkout", "main"]);
    gitIn(remote, ["merge", "--no-ff", "-q", "-m", "merge side", "side"]);
    const base = gitIn(remote, ["rev-parse", "HEAD"]);
    gitIn(remote, ["checkout", "pr"]);
    const head = commit(
      remote,
      { "packages/ui/src/ui.tsx": "export const Ui = 1;\n" },
      "H1",
    );

    const cloneParent = mkdtempSync(join(tmpdir(), "guia-qa-track-clone-"));
    tempDirs.push(cloneParent);
    const clone = join(cloneParent, "pr");
    const cloned = spawnSync(
      "git",
      [
        "clone",
        "--quiet",
        "--depth=3",
        "--no-tags",
        "--branch",
        "pr",
        `file://${remote}`,
        clone,
      ],
      { encoding: "utf8", env: isolatedGitEnv() },
    );
    expect(cloned.status, cloned.stderr).toBe(0);
    gitIn(clone, [
      "fetch",
      "--quiet",
      "--no-tags",
      "--depth=3",
      "origin",
      base,
    ]);
    const git = (args: string[]) => {
      const run = spawnSync("git", args, {
        cwd: clone,
        encoding: "utf8",
        env: isolatedGitEnv(),
      });
      return { status: run.status ?? 1, stdout: run.stdout ?? "" };
    };

    expect(prChangedFiles({ base, head, git })).toEqual([
      "packages/ui/src/ui.tsx",
    ]);
  });

  it("writes single-line-safe track, path_track, and reason to GITHUB_OUTPUT and stdout", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "hi\n" }, "base");
    const head = commit(
      dir,
      { "packages/ui/src/Button.tsx": "export const B = () => null;\n" },
      "ui change",
    );
    const outFile = join(dir, "github_output.txt");

    const ok = spawnSync(process.execPath, [CLI], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...isolatedGitEnv(),
        PR_BASE_SHA: base,
        PR_HEAD_SHA: head,
        PR_LABELS: JSON.stringify([]),
        GITHUB_OUTPUT: outFile,
      },
    });
    expect(ok.status).toBe(0);
    const outputText = readFileSync(outFile, "utf8");
    expect(ok.stdout).toBe(outputText);
    expect(outputText).toMatch(/^track=ui$/m);
    expect(outputText).toMatch(/^path_track=ui$/m);
    expect(outputText).toMatch(/^reason=.+$/m);

    const outFail = join(dir, "github_output_fail.txt");
    const failSafe = spawnSync(process.execPath, [CLI], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...isolatedGitEnv(),
        PR_BASE_SHA: "0000000000000000000000000000000000000000",
        PR_HEAD_SHA: head,
        PR_LABELS: JSON.stringify([]),
        GITHUB_OUTPUT: outFail,
      },
    });
    expect(failSafe.status).toBe(0);
    const failText = readFileSync(outFail, "utf8");
    expect(failText).toMatch(/^track=ui-api$/m);
    expect(failText).toMatch(/^path_track=ui-api$/m);
    expect(failText).toMatch(/^reason=.+$/m);
  });
});
