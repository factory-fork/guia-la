import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildChildEnv,
  defaultRun,
  deployPreview,
  main,
  previewName,
  removePreview,
  removePreviewAndRecheck,
  stamp,
  sweepClosedPreviews,
  validatePreviewUrl,
} from "./preview.mjs";

/**
 * Web preview per pull request (Phase 04, PR 04-2).
 *
 * The deploy step must never claim a stale preview is fresh: it polls
 * live-commit.json until the preview names HEAD_SHA and checks the places
 * page. The token is never read, printed or passed to Wrangler in argv.
 */

const SHA = "0123456789abcdef0123456789abcdef01234567";
const OLD_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const URL = "https://pr-12.guia-la-preview.workers.dev";
const RAW_MARKER = "RAW_WRANGLER_JSON_MARKER";
const TOKEN_VALUE = "test-token-value-not-real";
const GH_TOKEN = "gh-test-token-not-real";
const REPO = "owner/guia.la";
const apiPullUrl = (n: string | number) =>
  `https://api.github.com/repos/${REPO}/pulls/${n}`;
const apiOpen = () => jsonResponse(200, { state: "open", head: { sha: SHA } });
const apiClosed = () =>
  jsonResponse(200, { state: "closed", head: { sha: SHA } });
const GH_ENV = { GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: GH_TOKEN };
// Built from parts so the secret scanners do not read this hostile fixture
// (a URL with credentials) as a real credential in the source.
const CRED_URL = `https://${["user", "pass"].join(":")}@pr-12.guia-la-preview.workers.dev`;
const USER_URL = `https://${["user"].join("")}@pr-12.guia-la-preview.workers.dev`;

interface FakeResponse {
  status: number;
  ok: boolean;
  headers: Headers;
  text: () => Promise<string>;
}

function jsonResponse(status: number, body: unknown): FakeResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "content-type": "application/json" }),
    text: async () => JSON.stringify(body),
  };
}

function htmlResponse(status: number, body: string): FakeResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
    text: async () => body,
  };
}

interface FetchInit {
  cache?: string;
  redirect?: string;
  signal?: unknown;
  headers?: Record<string, string>;
}
interface FetchCall {
  url: string;
  init?: FetchInit;
}

const tempDirs: string[] = [];
const stdout: string[] = [];
const stderr: string[] = [];

beforeEach(() => {
  stdout.length = 0;
  stderr.length = 0;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function wranglerOk(url: string = URL): string {
  return JSON.stringify({
    preview: { name: "pr-12", slug: RAW_MARKER, urls: [url] },
    deployment: { id: RAW_MARKER },
  });
}

function noSleep(): Promise<void> {
  return Promise.resolve();
}

/** A wall clock that only moves when the injected sleep advances it by ms. */
function fakeClock(start = 0) {
  let t = start;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
}

describe("previewName", () => {
  it("names a preview pr-<n>", () => {
    expect(previewName("1")).toBe("pr-1");
    expect(previewName("12")).toBe("pr-12");
    expect(previewName(12)).toBe("pr-12");
  });

  it.each([
    "",
    "0",
    "-1",
    "1.5",
    "12a",
    "../12",
    "12; rm -rf /",
    " 12",
    "12 ",
    "0012",
    "99999999999",
  ])("throws for hostile PR number %j", (value) => {
    expect(() => previewName(value)).toThrow(/pull request/i);
  });

  it.each([undefined, null, {}, [], 1.5, -3, 0])(
    "throws for non-string PR number %j",
    (value) => {
      expect(() => previewName(value)).toThrow(/pull request/i);
    },
  );
});

describe("stamp", () => {
  it("writes live-commit.json naming the commit", () => {
    const dist = tempDir("web-preview-stamp-");
    writeFileSync(join(dist, "index.html"), "<html></html>");

    stamp(dist, SHA);

    const written = readFileSync(join(dist, "live-commit.json"), "utf8");
    expect(JSON.parse(written)).toEqual({ commit: SHA });
    expect(written.trim()).toBe(`{"commit":"${SHA}"}`);
  });

  it.each([
    "0123456789ABCDEF0123456789abcdef01234567",
    "0123",
    "g123456789abcdef0123456789abcdef01234567",
    "",
  ])("throws for bad sha %j", (sha) => {
    const dist = tempDir("web-preview-stamp-");
    writeFileSync(join(dist, "index.html"), "<html></html>");

    expect(() => stamp(dist, sha)).toThrow(/40 lowercase hex|commit/i);
    expect(existsSync(join(dist, "live-commit.json"))).toBe(false);
  });

  it("throws when index.html is missing", () => {
    const dist = tempDir("web-preview-stamp-");

    expect(() => stamp(dist, SHA)).toThrow(/index\.html/);
  });
});

describe("validatePreviewUrl", () => {
  it("accepts an https workers.dev root url", () => {
    expect(validatePreviewUrl(URL)).toBe(URL);
    expect(validatePreviewUrl(`${URL}/`)).toBe(URL);
  });

  it.each([
    "http://pr-12.guia-la-preview.workers.dev",
    "https://example.com",
    "https://pr-12.guia-la-preview.workers.dev.evil.example",
    "https://evilworkers.dev",
    "https://workers.dev",
    "https://pr-12.guia-la-preview.workers.dev/places",
    "https://pr-12.guia-la-preview.workers.dev/?x=1",
    "https://pr-12.guia-la-preview.workers.dev:8443",
    CRED_URL,
    USER_URL,
    "https://pr-12.guia-la-preview.workers.dev/#frag",
    "not a url",
    "",
  ])("rejects %j", (url) => {
    expect(() => validatePreviewUrl(url)).toThrow(/preview url/i);
  });
});

describe("deployPreview", () => {
  it("deploys, polls until fresh, checks places, writes output and summary, and never prints raw wrangler JSON", async () => {
    const dir = tempDir("web-preview-deploy-");
    const githubOutput = join(dir, "github-output");
    const summary = join(dir, "github-summary");
    writeFileSync(githubOutput, "");
    writeFileSync(summary, "");

    const runCalls: string[][] = [];
    const runHeadShas: unknown[] = [];
    const events: string[] = [];
    const run = (args: string[], headSha?: unknown) => {
      events.push("run");
      runCalls.push(args);
      runHeadShas.push(headSha);
      return wranglerOk();
    };
    const fetchCalls: FetchCall[] = [];
    let liveCalls = 0;
    const fetchFn = async (url: string, init?: FetchInit) => {
      fetchCalls.push({ url, init });
      if (url === apiPullUrl(12)) {
        events.push("fetch-api");
        return apiOpen();
      }
      if (url.endsWith("/live-commit.json")) {
        liveCalls += 1;
        return jsonResponse(
          200,
          liveCalls === 1 ? { commit: OLD_SHA } : { commit: SHA },
        );
      }
      if (url === `${URL}/en/places/`) {
        return htmlResponse(
          200,
          "<!doctype html><html><body>Places</body></html>",
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const sleeps: number[] = [];
    const sleep = async (ms: number) => {
      sleeps.push(ms);
    };

    const result = await deployPreview(
      {
        PR_NUMBER: "12",
        HEAD_SHA: SHA,
        GITHUB_OUTPUT: githubOutput,
        GITHUB_STEP_SUMMARY: summary,
        CLOUDFLARE_API_TOKEN: TOKEN_VALUE,
        ...GH_ENV,
      },
      { run, fetch: fetchFn, sleep },
    );

    expect(result).toEqual({ name: "pr-12", url: URL, commit: SHA });
    expect(runCalls).toEqual([["preview", "--name", "pr-12", "--json"]]);
    // Deploy tells the runner the validated head SHA so the child env can
    // label the deployment with it (GITHUB_SHA), not the merge commit.
    expect(runHeadShas).toEqual([SHA]);
    expect(runCalls.flat().join(" ")).not.toContain(TOKEN_VALUE);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain(TOKEN_VALUE);
    expect(stderr.join("")).not.toContain(RAW_MARKER);
    expect(sleeps).toEqual([3000]);
    expect(events.slice(0, 2)).toEqual(["fetch-api", "run"]);
    expect(fetchCalls.map((call) => call.url)).toEqual([
      apiPullUrl(12),
      `${URL}/live-commit.json`,
      `${URL}/live-commit.json`,
      `${URL}/en/places/`,
      // The PR is read again after the smoke checks, before any output.
      apiPullUrl(12),
    ]);
    expect(
      fetchCalls.filter((call) => call.url === apiPullUrl(12)),
    ).toHaveLength(2);
    expect(fetchCalls[0]?.init?.headers?.Authorization).toBe(
      `Bearer ${GH_TOKEN}`,
    );
    expect(fetchCalls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    for (const call of fetchCalls) {
      expect(call.init?.signal).toBeInstanceOf(AbortSignal);
      expect(stdout.join("") + stderr.join("")).not.toContain(GH_TOKEN);
    }
    expect(fetchCalls[1]?.init?.cache).toBe("no-store");
    expect(fetchCalls[1]?.init?.redirect).toBe("manual");
    expect(fetchCalls[3]?.init?.cache).toBe("no-store");
    expect(fetchCalls[3]?.init?.redirect).toBe("manual");
    expect(readFileSync(githubOutput, "utf8")).toContain(`url=${URL}`);
    const summaryText = readFileSync(summary, "utf8");
    expect(summaryText).toContain(URL);
    expect(summaryText).toContain(SHA);
    expect(summaryText).toContain("Public preview, not production");
  });

  it("fails as obsolete when the PR head changed after the smoke checks, without deleting", async () => {
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return wranglerOk();
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1
          ? apiOpen()
          : jsonResponse(200, { state: "open", head: { sha: OLD_SHA } });
      }
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      return htmlResponse(200, "<html></html>");
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/obsolete run/i);
    expect(apiCalls).toBe(2);
    // The newer run updates the preview; this one must not delete it.
    expect(runCalls).toEqual([["preview", "--name", "pr-12", "--json"]]);
  });

  it("deletes the preview and fails when the PR closed after the smoke checks, writing no output or summary", async () => {
    const dir = tempDir("web-preview-closed-");
    const githubOutput = join(dir, "github-output");
    const summary = join(dir, "github-summary");
    writeFileSync(githubOutput, "");
    writeFileSync(summary, "");

    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return args[1] === "delete" ? "" : wranglerOk();
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1 ? apiOpen() : apiClosed();
      }
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      return htmlResponse(200, "<html></html>");
    };

    await expect(
      deployPreview(
        {
          PR_NUMBER: "12",
          HEAD_SHA: SHA,
          GITHUB_OUTPUT: githubOutput,
          GITHUB_STEP_SUMMARY: summary,
          ...GH_ENV,
        },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/obsolete run.*closed during the deploy.*deleted/i);

    expect(runCalls).toEqual([
      ["preview", "--name", "pr-12", "--json"],
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(readFileSync(githubOutput, "utf8")).toBe("");
    expect(readFileSync(summary, "utf8")).toBe("");
    expect(stdout.join("")).not.toContain("preview:");
  });

  it("still deletes the preview when the PR closed after a smoke failure, keeping the smoke error", async () => {
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return args[1] === "delete" ? "" : wranglerOk();
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1 ? apiOpen() : apiClosed();
      }
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      return jsonResponse(404, { error: "nope" });
    };

    let message = "";
    try {
      await deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      );
    } catch (caught) {
      message = caught instanceof Error ? caught.message : String(caught);
    }

    expect(message).toMatch(/obsolete run/i);
    expect(message).toMatch(/closed during the deploy/i);
    expect(message).toMatch(/places/i);
    expect(runCalls).toEqual([
      ["preview", "--name", "pr-12", "--json"],
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
  });

  it("rechecks the PR after a Wrangler failure and deletes the preview when it closed", async () => {
    const failure = new Error("wrangler exited 1") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "wrangler boom on stderr";
    failure.stdout = RAW_MARKER;
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      if (args[1] === "delete") return "";
      throw failure;
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1 ? apiOpen() : apiClosed();
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    let message = "";
    try {
      await deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      );
    } catch (caught) {
      message = caught instanceof Error ? caught.message : String(caught);
    }

    expect(message).toMatch(/closed during the deploy/i);
    expect(message).toMatch(/wrangler preview failed/i);
    expect(message).toContain("wrangler exited 1");
    expect(runCalls).toEqual([
      ["preview", "--name", "pr-12", "--json"],
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
  });

  it.each([
    ["output that is not JSON", "not json", /not JSON/],
    ["output without a preview url", "{}", /no preview url/],
  ])(
    "rechecks the PR after Wrangler %s and deletes the preview when it closed",
    async (_label, wranglerOutput, expected) => {
      const runCalls: string[][] = [];
      const run = (args: string[]) => {
        runCalls.push(args);
        return args[1] === "delete" ? "" : wranglerOutput;
      };
      let apiCalls = 0;
      const fetchFn = async (url: string) => {
        if (url !== apiPullUrl(12)) throw new Error(`unexpected fetch ${url}`);
        apiCalls += 1;
        return apiCalls === 1 ? apiOpen() : apiClosed();
      };

      await expect(
        deployPreview(
          { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
          { run, fetch: fetchFn, sleep: noSleep },
        ),
      ).rejects.toThrow(expected);
      expect(runCalls).toEqual([
        ["preview", "--name", "pr-12", "--json"],
        ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
      ]);
    },
  );

  it("names the preview as possibly online when the delete after a close fails", async () => {
    const deleteFailure = new Error("delete failed") as Error & {
      stderr: string;
      stdout: string;
    };
    deleteFailure.stderr = "code: 9999 something else";
    deleteFailure.stdout = "";
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      if (args[1] === "delete") throw deleteFailure;
      return wranglerOk();
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1 ? apiOpen() : apiClosed();
      }
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      return htmlResponse(200, "<html></html>");
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/pr-12.*may still be online/i);
    expect(runCalls).toEqual([
      ["preview", "--name", "pr-12", "--json"],
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
  });

  it("fails closed when the PR cannot be read after the smoke checks", async () => {
    const dir = tempDir("web-preview-unreadable-");
    const githubOutput = join(dir, "github-output");
    writeFileSync(githubOutput, "");
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) {
        apiCalls += 1;
        return apiCalls === 1
          ? apiOpen()
          : jsonResponse(500, { message: "boom" });
      }
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      return htmlResponse(200, "<html></html>");
    };

    await expect(
      deployPreview(
        {
          PR_NUMBER: "12",
          HEAD_SHA: SHA,
          GITHUB_OUTPUT: githubOutput,
          ...GH_ENV,
        },
        { run: () => wranglerOk(), fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/could not verify/i);
    expect(readFileSync(githubOutput, "utf8")).toBe("");
    expect(stdout.join("")).not.toContain("preview:");
  });

  it("fails when the preview stays stale for the whole poll window", async () => {
    const run = () => wranglerOk();
    let liveCalls = 0;
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) return apiOpen();
      liveCalls += 1;
      return jsonResponse(200, { commit: OLD_SHA });
    };
    const clock = fakeClock();

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: clock.sleep, now: clock.now },
      ),
    ).rejects.toThrow(/stale or unreachable|did not serve/i);
    // Polls at 0s, 3s, ..., 90s on the injected wall clock.
    expect(liveCalls).toBe(31);
    expect(clock.sleeps).toHaveLength(30);
  });

  it("makes one last attempt, then stops, when one sleep jumps past the wall-clock deadline", async () => {
    const run = () => wranglerOk();
    let liveCalls = 0;
    let t = 0;
    const sleeps: number[] = [];
    const fetchFn = async (url: string) => {
      if (url === apiPullUrl(12)) return apiOpen();
      liveCalls += 1;
      return jsonResponse(200, { commit: OLD_SHA });
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        {
          run,
          fetch: fetchFn,
          // One sleep jumps the wall clock past the 90s deadline; counting
          // sleeps (3s each) would poll 31 times, a deadline polls twice.
          sleep: async (ms: number) => {
            sleeps.push(ms);
            t += 100_000;
          },
          now: () => t,
        },
      ),
    ).rejects.toThrow(/stale or unreachable|did not serve/i);
    expect(liveCalls).toBe(2);
    expect(sleeps).toEqual([3000]);
  });

  it("fails when the preview is unreachable", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string): Promise<FakeResponse> => {
      if (url === apiPullUrl(12)) return apiOpen();
      throw new Error("connection refused");
    };
    const clock = fakeClock();

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: clock.sleep, now: clock.now },
      ),
    ).rejects.toThrow(/stale or unreachable|did not serve/i);
  });

  it("rejects a preview url on another host before fetching", async () => {
    const run = () => wranglerOk("https://evil.example.com");
    const fetchFn = vi.fn(async (url: string) =>
      url === apiPullUrl(12) ? apiOpen() : jsonResponse(200, { commit: SHA }),
    );

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/preview url/i);
    // Only the two PR reads (before and after Wrangler), never that host.
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([
      apiPullUrl(12),
      apiPullUrl(12),
    ]);
  });

  it("rejects a preview url with a path, port or credentials", async () => {
    for (const url of [
      "https://pr-12.guia-la-preview.workers.dev/places",
      "https://pr-12.guia-la-preview.workers.dev:8443",
      CRED_URL,
    ]) {
      const run = () => wranglerOk(url);
      await expect(
        deployPreview(
          { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
          {
            run,
            fetch: vi.fn(async (u: string) =>
              u === apiPullUrl(12) ? apiOpen() : jsonResponse(200, {}),
            ),
            sleep: noSleep,
          },
        ),
      ).rejects.toThrow(/preview url/i);
    }
  });

  it("fails when the places page is not 200 HTML", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string) =>
      url === apiPullUrl(12)
        ? apiOpen()
        : url.endsWith("/live-commit.json")
          ? jsonResponse(200, { commit: SHA })
          : jsonResponse(404, { error: "nope" });

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/places/i);
  });

  it("fails when /en/places/ is 200 text/html but its body has no <html", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string) =>
      url === apiPullUrl(12)
        ? apiOpen()
        : url.endsWith("/live-commit.json")
          ? jsonResponse(200, { commit: SHA })
          : // content-type says text/html; the body alone must prove HTML.
            htmlResponse(200, "Places, but not a page");

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/places/i);
  });

  it("accepts /en/places/ whose body has an uppercase <HTML tag", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string) =>
      url === apiPullUrl(12)
        ? apiOpen()
        : url.endsWith("/live-commit.json")
          ? jsonResponse(200, { commit: SHA })
          : htmlResponse(200, '<HTML LANG="en"><BODY>Places</BODY></HTML>');

    const result = await deployPreview(
      { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep },
    );
    expect(result.commit).toBe(SHA);
  });

  it("prints wrangler stderr, not its raw stdout, on a wrangler failure", async () => {
    const failure = new Error("wrangler exited 1") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "wrangler boom on stderr";
    failure.stdout = RAW_MARKER;
    const run = () => {
      throw failure;
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        {
          run,
          fetch: async (u: string) =>
            u === apiPullUrl(12) ? apiOpen() : jsonResponse(200, {}),
          sleep: noSleep,
        },
      ),
    ).rejects.toThrow(/wrangler preview failed/i);
    expect(stderr.join("")).toContain("wrangler boom on stderr");
    expect(stderr.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain("wrangler boom");
  });

  it("fails before running wrangler on a hostile PR number or bad sha", async () => {
    const run = vi.fn(() => wranglerOk());

    await expect(
      deployPreview(
        { PR_NUMBER: "12; rm -rf /", HEAD_SHA: SHA },
        { run, fetch: async () => jsonResponse(200, {}), sleep: noSleep },
      ),
    ).rejects.toThrow(/pull request/i);
    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: "ABC" },
        { run, fetch: async () => jsonResponse(200, {}), sleep: noSleep },
      ),
    ).rejects.toThrow(/40 lowercase hex|commit/i);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    [
      "obsolete SHA",
      () => jsonResponse(200, { state: "open", head: { sha: OLD_SHA } }),
    ],
    [
      "closed PR",
      () => jsonResponse(200, { state: "closed", head: { sha: SHA } }),
    ],
  ])(
    "refuses to deploy an obsolete run (%s) and never calls wrangler",
    async (_label, apiResponse) => {
      const run = vi.fn(() => wranglerOk());
      const fetchFn = vi.fn(async () => apiResponse());

      await expect(
        deployPreview(
          { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
          { run, fetch: fetchFn, sleep: noSleep },
        ),
      ).rejects.toThrow(/obsolete run/i);
      expect(run).not.toHaveBeenCalled();
      expect(stdout.join("") + stderr.join("")).not.toContain(GH_TOKEN);
    },
  );

  it("fails closed and never calls wrangler when the PR state cannot be read", async () => {
    const run = vi.fn(() => wranglerOk());
    for (const fetchFn of [
      vi.fn(async () => jsonResponse(500, { message: "boom" })),
      vi.fn(async () => {
        throw new Error("network down");
      }),
    ]) {
      await expect(
        deployPreview(
          { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
          { run, fetch: fetchFn, sleep: noSleep },
        ),
      ).rejects.toThrow(/could not verify|obsolete run/i);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("fails before wrangler without GITHUB_TOKEN", async () => {
    const run = vi.fn(() => wranglerOk());
    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, GITHUB_REPOSITORY: REPO },
        { run, fetch: vi.fn(async () => apiOpen()), sleep: noSleep },
      ),
    ).rejects.toThrow(/GITHUB_TOKEN/);
    expect(run).not.toHaveBeenCalled();
  });

  it("does not follow redirects on the smoke checks: a redirect is not a pass", async () => {
    const run = () => wranglerOk();
    const inits: FetchInit[] = [];
    let liveCalls = 0;
    const fetchFn = async (url: string, init?: FetchInit) => {
      if (url === apiPullUrl(12)) return apiOpen();
      inits.push(init ?? {});
      if (url.endsWith("/live-commit.json")) {
        liveCalls += 1;
        // A redirect-following fetch would land on a fresh page; manual
        // redirect surfaces the 302, which must not count as fresh.
        if (init?.redirect !== "manual") {
          return jsonResponse(200, { commit: SHA });
        }
        return liveCalls === 1
          ? jsonResponse(302, {})
          : jsonResponse(200, { commit: SHA });
      }
      return htmlResponse(200, "<html></html>");
    };

    const result = await deployPreview(
      { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep },
    );
    expect(result.commit).toBe(SHA);
    expect(liveCalls).toBe(2);
    expect(inits.every((init) => init.redirect === "manual")).toBe(true);
    expect(inits.every((init) => init.signal instanceof AbortSignal)).toBe(
      true,
    );
  });

  it("fails when the places page only answers with a redirect", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string, init?: FetchInit) => {
      if (url === apiPullUrl(12)) return apiOpen();
      if (url.endsWith("/live-commit.json")) {
        return jsonResponse(200, { commit: SHA });
      }
      // Following the redirect would reach a 200 page; manual surfaces 302.
      return init?.redirect === "manual"
        ? htmlResponse(302, "")
        : htmlResponse(200, "<html></html>");
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA, ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/places/i);
  });
});

describe("removePreview", () => {
  it("deletes by name after the closed check and ignores PREVIEW_URL", async () => {
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };
    const fetchFn = vi.fn(async () => apiClosed());

    const result = await removePreview(
      { PR_NUMBER: "12", PREVIEW_URL: URL, ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep },
    );

    expect(result.deleted).toBe(true);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([apiPullUrl(12)]);
    expect(fetchFn.mock.calls[0]?.[1]?.headers?.Authorization).toBe(
      `Bearer ${GH_TOKEN}`,
    );
    expect(fetchFn.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(stdout.join("") + stderr.join("")).not.toContain(GH_TOKEN);
  });

  it("treats code 10025 (preview does not exist) as success", async () => {
    const failure = new Error("delete failed") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "code: 10025 preview not found";
    failure.stdout = RAW_MARKER;
    const run = () => {
      throw failure;
    };
    const fetchFn = vi.fn(async () => apiClosed());

    const result = await removePreview(
      { PR_NUMBER: "12", PREVIEW_URL: URL, ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep },
    );

    expect(result.deleted).toBe(false);
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([apiPullUrl(12)]);
  });

  it("throws on any other wrangler failure, printing only stderr", async () => {
    const failure = new Error("delete failed") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "code: 9999 something else";
    failure.stdout = RAW_MARKER;
    const run = () => {
      throw failure;
    };

    await expect(
      removePreview(
        { PR_NUMBER: "12", ...GH_ENV },
        { run, fetch: async () => apiClosed(), sleep: noSleep },
      ),
    ).rejects.toThrow(/wrangler preview delete failed/i);
    expect(stderr.join("")).toContain("code: 9999");
    expect(stderr.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
  });

  it("never polls PREVIEW_URL after a delete (no URL polling in remove)", async () => {
    const run = () => "";
    const urls: string[] = [];
    const fetchFn = async (url: string) => {
      urls.push(url);
      return apiClosed();
    };

    const result = await removePreview(
      { PR_NUMBER: "12", PREVIEW_URL: `${URL}/`, ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep },
    );

    expect(result.deleted).toBe(true);
    expect(urls).toEqual([apiPullUrl(12)]);
  });

  it("refuses to delete for a reopened (open) PR and never calls wrangler", async () => {
    const run = vi.fn(() => "");

    await expect(
      removePreview(
        { PR_NUMBER: "12", ...GH_ENV },
        { run, fetch: async () => apiOpen(), sleep: noSleep },
      ),
    ).rejects.toThrow(/obsolete run/i);
    expect(run).not.toHaveBeenCalled();
  });

  it("fails closed and never calls wrangler when the PR state cannot be read", async () => {
    const run = vi.fn(() => "");

    await expect(
      removePreview(
        { PR_NUMBER: "12", ...GH_ENV },
        {
          run,
          fetch: async () => jsonResponse(500, { message: "boom" }),
          sleep: noSleep,
        },
      ),
    ).rejects.toThrow(/could not verify|obsolete run/i);
    expect(run).not.toHaveBeenCalled();
  });

  it("fails before running wrangler on a hostile PR number", async () => {
    const run = vi.fn(() => "");

    const fetchFn = vi.fn(async () => apiClosed());
    await expect(
      removePreview(
        { PR_NUMBER: "../12", ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/pull request/i);
    expect(run).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("removePreviewAndRecheck", () => {
  it("fails when the PR reopens during a real delete, after one delete", async () => {
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };
    let apiCalls = 0;
    const fetchFn = async (url: string) => {
      if (url !== apiPullUrl(12)) throw new Error(`unexpected fetch ${url}`);
      apiCalls += 1;
      return apiCalls === 1 ? apiClosed() : apiOpen();
    };

    await expect(
      removePreviewAndRecheck(
        { PR_NUMBER: "12", ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(
      "web-preview: pull request #12 reopened during the delete: re-run all jobs of its latest Web preview run",
    );
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(apiCalls).toBe(2);
  });

  it("succeeds when the PR is still closed after a real delete, with exactly two PR reads", async () => {
    const fetchFn = vi.fn(async () => apiClosed());

    const result = await removePreviewAndRecheck(
      { PR_NUMBER: "12", ...GH_ENV },
      { run: () => "", fetch: fetchFn, sleep: noSleep },
    );

    expect(result).toEqual({
      name: "pr-12",
      deleted: true,
      alreadyGone: false,
    });
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([
      apiPullUrl(12),
      apiPullUrl(12),
    ]);
  });

  it("reads the PR only once when the preview was already gone", async () => {
    const failure = new Error("delete failed") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "code: 10025 preview not found";
    failure.stdout = "";
    const fetchFn = vi.fn(async () => apiClosed());

    const result = await removePreviewAndRecheck(
      { PR_NUMBER: "12", ...GH_ENV },
      {
        run: () => {
          throw failure;
        },
        fetch: fetchFn,
        sleep: noSleep,
      },
    );

    expect(result).toEqual({
      name: "pr-12",
      deleted: false,
      alreadyGone: true,
    });
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([apiPullUrl(12)]);
  });

  it("fails saying the preview was deleted when the PR cannot be read again", async () => {
    let apiCalls = 0;
    const fetchFn = async () => {
      apiCalls += 1;
      return apiCalls === 1
        ? apiClosed()
        : jsonResponse(500, { message: "boom" });
    };

    await expect(
      removePreviewAndRecheck(
        { PR_NUMBER: "12", ...GH_ENV },
        { run: () => "", fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/deleted.*could not be read again/i);
    expect(apiCalls).toBe(2);
  });

  it("makes main remove use the recheck", async () => {
    let apiCalls = 0;
    const fetchFn = async () => {
      apiCalls += 1;
      return apiCalls === 1 ? apiClosed() : apiOpen();
    };
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };

    await expect(
      main(
        ["remove"],
        { PR_NUMBER: "12", ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/reopened during the delete/);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(apiCalls).toBe(2);
  });
});

describe("sweepClosedPreviews", () => {
  const NOW = Date.parse("2026-12-16T12:00:00.000Z");
  const FRESH = "2026-12-16T10:00:00.000Z";
  // 16 days before NOW: outside even the 14-day sweep window.
  const OLD = "2026-11-30T10:00:00.000Z";

  function closedPr(number: number, over: Record<string, unknown> = {}) {
    return {
      number,
      state: "closed",
      closed_at: FRESH,
      updated_at: FRESH,
      head: { sha: SHA, repo: { full_name: REPO } },
      ...over,
    };
  }

  function sweepFetch(pages: Record<number, unknown[]>) {
    const calls: { url: string; init?: FetchInit }[] = [];
    const fetchFn = async (url: string, init?: FetchInit) => {
      calls.push({ url, init });
      const parsed = new globalThis.URL(url);
      if (parsed.pathname.endsWith("/pulls")) {
        const page = Number(parsed.searchParams.get("page") ?? "1");
        return jsonResponse(200, pages[page] ?? []);
      }
      return jsonResponse(200, {
        state: "closed",
        head: { sha: SHA, repo: { full_name: REPO } },
      });
    };
    return { calls, fetchFn };
  }

  it("pages until updated_at leaves the window, then deletes fresh same-repo PRs only", async () => {
    const { calls, fetchFn } = sweepFetch({
      1: [closedPr(12), closedPr(13)],
      2: [closedPr(14), closedPr(15, { closed_at: OLD, updated_at: OLD })],
      3: [closedPr(16)],
    });
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };

    const result = await sweepClosedPreviews(
      { ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
    );

    expect(result.removed).toEqual([12, 13, 14]);
    expect(result.alreadyGone).toEqual([]);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
      ["preview", "delete", "--name", "pr-13", "--skip-confirmation"],
      ["preview", "delete", "--name", "pr-14", "--skip-confirmation"],
    ]);
    const listUrls = calls
      .map((call) => call.url)
      .filter((url) => url.includes("/pulls?"));
    expect(listUrls).toHaveLength(2);
    expect(listUrls[0]).toContain("state=closed");
    expect(listUrls[0]).toContain("sort=updated");
    expect(listUrls[0]).toContain("direction=desc");
    expect(listUrls[0]).toContain("per_page=100");
    expect(listUrls[0]).toContain("page=1");
    expect(listUrls[1]).toContain("page=2");
    for (const call of calls) {
      expect(call.init?.signal).toBeInstanceOf(AbortSignal);
      expect(call.init?.headers?.Authorization).toBe(`Bearer ${GH_TOKEN}`);
    }
    expect(stdout.join("") + stderr.join("")).not.toContain(GH_TOKEN);
  });

  it("skips fork PRs in the sweep", async () => {
    const forkPr = closedPr(20, {
      head: { sha: SHA, repo: { full_name: "someone/fork" } },
    });
    const { fetchFn } = sweepFetch({ 1: [forkPr, closedPr(21)] });
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };

    const result = await sweepClosedPreviews(
      { ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
    );

    expect(result.removed).toEqual([21]);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-21", "--skip-confirmation"],
    ]);
  });

  it("treats code 10025 as success in the sweep", async () => {
    const { fetchFn } = sweepFetch({ 1: [closedPr(12), closedPr(13)] });
    const failure = new Error("delete failed") as Error & {
      stderr: string;
      stdout: string;
    };
    failure.stderr = "code: 10025 preview not found";
    failure.stdout = RAW_MARKER;
    const run = (args: string[]) => {
      if (args.includes("pr-12")) throw failure;
      return "";
    };

    const result = await sweepClosedPreviews(
      { ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
    );

    expect(result.alreadyGone).toEqual([12]);
    expect(result.removed).toEqual([13]);
  });

  it("continues past one failure, then fails naming the failed PRs", async () => {
    const { fetchFn } = sweepFetch({ 1: [closedPr(12), closedPr(13)] });
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      if (args.includes("pr-12")) {
        const failure = new Error("delete failed") as Error & {
          stderr: string;
          stdout: string;
        };
        failure.stderr = "code: 9999 something else";
        failure.stdout = "";
        throw failure;
      }
      return "";
    };

    await expect(
      sweepClosedPreviews(
        { ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
      ),
    ).rejects.toThrow(/#12: web-preview: wrangler preview delete failed/);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
      ["preview", "delete", "--name", "pr-13", "--skip-confirmation"],
    ]);
  });

  it("keeps each failed PR's failure text on its own line", async () => {
    const { fetchFn } = sweepFetch({ 1: [closedPr(12), closedPr(13)] });
    const run = () => {
      const failure = new Error("delete failed") as Error & {
        stderr: string;
        stdout: string;
      };
      failure.stderr = "code: 9999 something else";
      failure.stdout = "";
      throw failure;
    };

    let message = "";
    try {
      await sweepClosedPreviews(
        { ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
      );
    } catch (caught) {
      message = caught instanceof Error ? caught.message : String(caught);
    }

    const lines = message.split("\n");
    expect(lines.find((line) => line.startsWith("#12: "))).toMatch(
      /wrangler preview delete failed/,
    );
    expect(lines.find((line) => line.startsWith("#13: "))).toMatch(
      /wrangler preview delete failed/,
    );
    expect(lines.filter((line) => line.startsWith("#"))).toHaveLength(2);
  });

  it("includes PRs closed within 14 days", async () => {
    // 13 days before NOW: inside the 14-day window, outside the old 3 days.
    const THIRTEEN_DAYS_AGO = "2026-12-03T10:00:00.000Z";
    const { fetchFn } = sweepFetch({
      1: [
        closedPr(17, {
          closed_at: THIRTEEN_DAYS_AGO,
          updated_at: THIRTEEN_DAYS_AGO,
        }),
        closedPr(18, { closed_at: OLD, updated_at: OLD }),
      ],
    });
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };

    const result = await sweepClosedPreviews(
      { ...GH_ENV },
      { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
    );

    expect(result.removed).toEqual([17]);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-17", "--skip-confirmation"],
    ]);
  });

  it("throws when the sweep list answer is not an array, never looking like no PRs", async () => {
    const run = vi.fn(() => "");
    const fetchFn = async () => jsonResponse(200, { message: "not a list" });

    await expect(
      sweepClosedPreviews(
        { ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
      ),
    ).rejects.toThrow(/not an array|sweep could not list/i);
    expect(run).not.toHaveBeenCalled();
  });

  it("reports a PR as failed when it is open again after a real sweep delete, and keeps going", async () => {
    const reads = new Map<string, number>();
    const fetchFn = async (url: string) => {
      if (url.includes("/pulls?")) {
        const page = Number(
          new globalThis.URL(url).searchParams.get("page") ?? "1",
        );
        return jsonResponse(
          200,
          page === 1 ? [closedPr(12), closedPr(13)] : [],
        );
      }
      const number = /\/pulls\/(\d+)$/.exec(url)?.[1] ?? "";
      const count = (reads.get(number) ?? 0) + 1;
      reads.set(number, count);
      // First read is remove's closed check; the sweep re-reads after a
      // real delete. PR 12 has reopened by then; PR 13 is still closed.
      if (number === "12" && count === 2) {
        return jsonResponse(200, {
          state: "open",
          head: { sha: SHA, repo: { full_name: REPO } },
        });
      }
      return apiClosed();
    };
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };

    await expect(
      sweepClosedPreviews(
        { ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
      ),
    ).rejects.toThrow(
      /#12: reopened during the sweep: re-run its latest Web preview run/,
    );
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
      ["preview", "delete", "--name", "pr-13", "--skip-confirmation"],
    ]);
    // PR 12 was read twice (guard + post-delete re-read); PR 13 likewise.
    expect(reads.get("12")).toBe(2);
    expect(reads.get("13")).toBe(2);
  });

  it("fails closed without deleting when the list cannot be read", async () => {
    const run = vi.fn(() => "");
    const fetchFn = async () => jsonResponse(500, { message: "boom" });

    await expect(
      sweepClosedPreviews(
        { ...GH_ENV },
        { run, fetch: fetchFn, sleep: noSleep, now: () => NOW },
      ),
    ).rejects.toThrow(/could not|sweep|list/i);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("buildChildEnv", () => {
  it("strips GitHub tokens, keeps other env, turns metrics off, and sets GITHUB_SHA to the deploy head SHA without mutating the source", () => {
    const source: Record<string, string> = {
      PATH: "/bin",
      GITHUB_TOKEN: GH_TOKEN,
      GH_TOKEN: GH_TOKEN,
      GITHUB_SHA: "merge-commit-sha",
      HEAD_SHA: SHA,
      CLOUDFLARE_API_TOKEN: TOKEN_VALUE,
    };

    const env = buildChildEnv(source, SHA);

    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.GH_TOKEN).toBeUndefined();
    // On pull_request GITHUB_SHA is the merge commit; Wrangler labels the
    // deployment with it, so deploy overrides it with HEAD_SHA.
    expect(env.GITHUB_SHA).toBe(SHA);
    expect(env.WRANGLER_SEND_METRICS).toBe("false");
    expect(env.PATH).toBe("/bin");
    expect(env.CLOUDFLARE_API_TOKEN).toBe(TOKEN_VALUE);
    expect(source.GITHUB_TOKEN).toBe(GH_TOKEN);
    expect(source.GITHUB_SHA).toBe("merge-commit-sha");
  });

  it("strips GitHub tokens even without a deploy head SHA", () => {
    const env = buildChildEnv({
      GITHUB_TOKEN: GH_TOKEN,
      GH_TOKEN: GH_TOKEN,
      KEEP: "yes",
    });

    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.GH_TOKEN).toBeUndefined();
    expect(env.KEEP).toBe("yes");
    expect(env.WRANGLER_SEND_METRICS).toBe("false");
  });
});

describe("defaultRun", () => {
  it("runs pnpm exec wrangler in tools/web-preview with metrics off, no GitHub tokens in the child env, and GITHUB_SHA from the deploy head SHA", () => {
    const dir = tempDir("web-preview-fake-pnpm-");
    const record = join(dir, "record.txt");
    writeFileSync(
      join(dir, "pnpm"),
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > "$FAKE_PNPM_RECORD"`,
        `printf 'cwd=%s\\nmetrics=%s\\n' "$PWD" "$WRANGLER_SEND_METRICS" >> "$FAKE_PNPM_RECORD"`,
        `printf 'github_token=%s\\ngh_token=%s\\ngithub_sha=%s\\n' "$GITHUB_TOKEN" "$GH_TOKEN" "$GITHUB_SHA" >> "$FAKE_PNPM_RECORD"`,
        "printf 'fake-stdout\\n'",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH ?? ""}`);
    vi.stubEnv("FAKE_PNPM_RECORD", record);
    vi.stubEnv("GITHUB_TOKEN", GH_TOKEN);
    vi.stubEnv("GH_TOKEN", GH_TOKEN);
    vi.stubEnv("GITHUB_SHA", "merge-commit-sha");

    const output = defaultRun(["preview", "--name", "pr-12", "--json"], SHA);

    expect(output).toContain("fake-stdout");
    const recorded = readFileSync(record, "utf8");
    expect(recorded).toContain(
      "exec\nwrangler\npreview\n--name\npr-12\n--json",
    );
    expect(recorded).toContain("metrics=false");
    expect(recorded).toContain(`cwd=${join(import.meta.dirname)}`);
    expect(recorded).toContain("github_token=\n");
    expect(recorded).toContain("gh_token=\n");
    expect(recorded).toContain(`github_sha=${SHA}\n`);
    expect(recorded).not.toContain(GH_TOKEN);
  });

  it("carries stderr on failure without hiding it in stdout", () => {
    const dir = tempDir("web-preview-fake-pnpm-fail-");
    writeFileSync(
      join(dir, "pnpm"),
      "#!/bin/sh\nprintf 'fake-stderr\\n' >&2\nprintf 'rawmarker\\n'\nexit 3\n",
      { mode: 0o755 },
    );
    vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH ?? ""}`);

    let caught: unknown;
    try {
      defaultRun(["preview", "--name", "pr-12", "--json"]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    const withStderr = caught as { stderr?: unknown; stdout?: unknown };
    expect(String(withStderr.stderr)).toContain("fake-stderr");
    expect(String(withStderr.stdout)).toContain("rawmarker");
  });
});
