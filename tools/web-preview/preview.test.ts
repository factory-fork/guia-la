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
  defaultRun,
  deployPreview,
  previewName,
  removePreview,
  stamp,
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

interface FetchCall {
  url: string;
  init?: { cache?: string };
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
    const run = (args: string[]) => {
      runCalls.push(args);
      return wranglerOk();
    };
    const fetchCalls: FetchCall[] = [];
    let liveCalls = 0;
    const fetchFn = async (url: string, init?: { cache?: string }) => {
      fetchCalls.push({ url, init });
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
      },
      { run, fetch: fetchFn, sleep },
    );

    expect(result).toEqual({ name: "pr-12", url: URL, commit: SHA });
    expect(runCalls).toEqual([["preview", "--name", "pr-12", "--json"]]);
    expect(runCalls.flat().join(" ")).not.toContain(TOKEN_VALUE);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain(TOKEN_VALUE);
    expect(stderr.join("")).not.toContain(RAW_MARKER);
    expect(sleeps).toEqual([3000]);
    expect(fetchCalls.map((call) => call.url)).toEqual([
      `${URL}/live-commit.json`,
      `${URL}/live-commit.json`,
      `${URL}/en/places/`,
    ]);
    expect(fetchCalls[0]?.init).toEqual({ cache: "no-store" });
    expect(fetchCalls[1]?.init).toEqual({ cache: "no-store" });
    expect(readFileSync(githubOutput, "utf8")).toContain(`url=${URL}`);
    const summaryText = readFileSync(summary, "utf8");
    expect(summaryText).toContain(URL);
    expect(summaryText).toContain(SHA);
    expect(summaryText).toContain("Public preview, not production");
  });

  it("fails when the preview stays stale for the whole poll window", async () => {
    const run = () => wranglerOk();
    let liveCalls = 0;
    const fetchFn = async () => {
      liveCalls += 1;
      return jsonResponse(200, { commit: OLD_SHA });
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/stale or unreachable|did not serve/i);
    // Polls at 0s, 3s, ..., 90s.
    expect(liveCalls).toBe(31);
  });

  it("fails when the preview is unreachable", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (): Promise<FakeResponse> => {
      throw new Error("connection refused");
    };

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/stale or unreachable|did not serve/i);
  });

  it("rejects a preview url on another host before fetching", async () => {
    const run = () => wranglerOk("https://evil.example.com");
    const fetchFn = vi.fn(async () => jsonResponse(200, { commit: SHA }));

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/preview url/i);
    expect(fetchFn).not.toHaveBeenCalled();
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
          { PR_NUMBER: "12", HEAD_SHA: SHA },
          {
            run,
            fetch: vi.fn(async () => jsonResponse(200, {})),
            sleep: noSleep,
          },
        ),
      ).rejects.toThrow(/preview url/i);
    }
  });

  it("fails when the places page is not 200 HTML", async () => {
    const run = () => wranglerOk();
    const fetchFn = async (url: string) =>
      url.endsWith("/live-commit.json")
        ? jsonResponse(200, { commit: SHA })
        : jsonResponse(404, { error: "nope" });

    await expect(
      deployPreview(
        { PR_NUMBER: "12", HEAD_SHA: SHA },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/places/i);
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
        { PR_NUMBER: "12", HEAD_SHA: SHA },
        { run, fetch: async () => jsonResponse(200, {}), sleep: noSleep },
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
});

describe("removePreview", () => {
  it("deletes by name and does not poll without PREVIEW_URL", async () => {
    const runCalls: string[][] = [];
    const run = (args: string[]) => {
      runCalls.push(args);
      return "";
    };
    const fetchFn = vi.fn(async () => jsonResponse(200, {}));

    const result = await removePreview(
      { PR_NUMBER: "12" },
      { run, fetch: fetchFn, sleep: noSleep },
    );

    expect(result.deleted).toBe(true);
    expect(runCalls).toEqual([
      ["preview", "delete", "--name", "pr-12", "--skip-confirmation"],
    ]);
    expect(fetchFn).not.toHaveBeenCalled();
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
    const fetchFn = vi.fn(async () => jsonResponse(200, { commit: SHA }));

    const result = await removePreview(
      { PR_NUMBER: "12", PREVIEW_URL: URL },
      { run, fetch: fetchFn, sleep: noSleep },
    );

    expect(result.deleted).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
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
        { PR_NUMBER: "12" },
        { run, fetch: async () => jsonResponse(200, {}), sleep: noSleep },
      ),
    ).rejects.toThrow(/wrangler preview delete failed/i);
    expect(stderr.join("")).toContain("code: 9999");
    expect(stderr.join("")).not.toContain(RAW_MARKER);
    expect(stdout.join("")).not.toContain(RAW_MARKER);
  });

  it("after a real delete, polls PREVIEW_URL until live-commit.json is no longer 200", async () => {
    const run = () => "";
    let calls = 0;
    const fetchFn = async (url: string, init?: { cache?: string }) => {
      calls += 1;
      expect(url).toBe(`${URL}/live-commit.json`);
      expect(init).toEqual({ cache: "no-store" });
      return calls < 3
        ? jsonResponse(200, { commit: SHA })
        : jsonResponse(404, { error: "gone" });
    };
    const sleeps: number[] = [];
    const sleep = async (ms: number) => {
      sleeps.push(ms);
    };

    const result = await removePreview(
      { PR_NUMBER: "12", PREVIEW_URL: `${URL}/` },
      { run, fetch: fetchFn, sleep },
    );

    expect(result.deleted).toBe(true);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([3000, 3000]);
  });

  it("fails when the preview still serves 200 for the whole poll window", async () => {
    const run = () => "";
    const fetchFn = async () => jsonResponse(200, { commit: SHA });

    await expect(
      removePreview(
        { PR_NUMBER: "12", PREVIEW_URL: URL },
        { run, fetch: fetchFn, sleep: noSleep },
      ),
    ).rejects.toThrow(/still serving|no longer|did not/i);
  });

  it("fails before running wrangler on a hostile PR number", async () => {
    const run = vi.fn(() => "");

    await expect(
      removePreview(
        { PR_NUMBER: "../12" },
        { run, fetch: async () => jsonResponse(200, {}), sleep: noSleep },
      ),
    ).rejects.toThrow(/pull request/i);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("defaultRun", () => {
  it("runs pnpm exec wrangler in tools/web-preview with metrics off", () => {
    const dir = tempDir("web-preview-fake-pnpm-");
    const record = join(dir, "record.txt");
    writeFileSync(
      join(dir, "pnpm"),
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > "$FAKE_PNPM_RECORD"`,
        `printf 'cwd=%s\\nmetrics=%s\\n' "$PWD" "$WRANGLER_SEND_METRICS" >> "$FAKE_PNPM_RECORD"`,
        "printf 'fake-stdout\\n'",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH ?? ""}`);
    vi.stubEnv("FAKE_PNPM_RECORD", record);

    const output = defaultRun(["preview", "--name", "pr-12", "--json"]);

    expect(output).toContain("fake-stdout");
    const recorded = readFileSync(record, "utf8");
    expect(recorded).toContain(
      "exec\nwrangler\npreview\n--name\npr-12\n--json",
    );
    expect(recorded).toContain("metrics=false");
    expect(recorded).toContain(`cwd=${join(import.meta.dirname)}`);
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
