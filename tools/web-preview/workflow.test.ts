import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for .github/workflows/web-preview.yml, wrangler.jsonc and
 * package.json (Phase 04, PR 04-2): same-repo PRs only, no Dependabot
 * secrets, the WEB_PREVIEW_ENABLED switch gates build/deploy but not the
 * remove job, build runs the app's code without any token, and every action
 * is pinned to a SHA already used in ci.yml (plus the named download action).
 */

const root = join(import.meta.dirname, "..", "..");
const raw = readFileSync(
  join(root, ".github", "workflows", "web-preview.yml"),
  "utf8",
);
const workflow = parseYaml(raw) as Record<string, unknown>;

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  "timeout-minutes"?: number;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  steps?: Step[];
}

const jobs = workflow.jobs as Record<string, Job>;
const HEAD_REF = "${{ github.event.pull_request.head.sha }}";

function stepsOf(job: Job): Step[] {
  return job.steps ?? [];
}

function runSteps(job: Job): Step[] {
  return stepsOf(job).filter((step) => step.run !== undefined);
}

function stepIndex(job: Job, predicate: (step: Step) => boolean): number {
  return stepsOf(job).findIndex(predicate);
}

describe("web-preview.yml triggers and permissions", () => {
  it("is named Web preview and triggers on the PR lifecycle", () => {
    expect(workflow.name).toBe("Web preview");
    const on = workflow.on as Record<string, unknown>;
    const pr = on.pull_request as { types: string[] };
    expect([...pr.types].sort()).toEqual(
      ["closed", "opened", "reopened", "synchronize"].sort(),
    );
    expect(Object.keys(on)).toEqual(["pull_request"]);
  });

  it("grants nothing at the top and only contents read per job", () => {
    expect(workflow.permissions).toEqual({});
    for (const job of Object.values(jobs)) {
      expect(job.permissions).toEqual({ contents: "read" });
    }
  });

  it("runs one preview run per PR and cancels superseded runs", () => {
    expect(workflow.concurrency).toEqual({
      group: "web-preview-${{ github.event.pull_request.number }}",
      "cancel-in-progress": true,
    });
  });

  it("sets a timeout on every job", () => {
    for (const job of Object.values(jobs)) {
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
    }
  });

  it("skips forks and Dependabot in every job", () => {
    for (const [name, job] of Object.entries(jobs)) {
      expect(job.if ?? "", name).toContain(
        "github.event.pull_request.head.repo.full_name == github.repository",
      );
      expect(job.if ?? "", name).toContain("github.actor != 'dependabot[bot]'");
    }
  });

  it("requires the switch for build but not for remove", () => {
    expect(jobs.build?.if ?? "").toContain(
      "vars.WEB_PREVIEW_ENABLED == 'true'",
    );
    expect(jobs.build?.if ?? "").toContain("github.event.action != 'closed'");
    expect(jobs.remove?.if ?? "").not.toContain("WEB_PREVIEW_ENABLED");
    expect(jobs.remove?.if ?? "").toContain("github.event.action == 'closed'");
  });

  it("explains the trigger policy, the switch and the build/deploy split in the header", () => {
    const header = raw.slice(0, raw.indexOf("name:"));
    expect(header).toContain("WEB_PREVIEW_ENABLED");
    expect(header).toMatch(/closed/);
    expect(header).toContain("without the token");
  });
});

describe("web-preview.yml build job", () => {
  const build = jobs.build as Job;

  it("holds no secret and names no Cloudflare token", () => {
    const serialized = JSON.stringify(build);
    expect(serialized).not.toContain("secrets.");
    expect(serialized).not.toContain("CLOUDFLARE");
  });

  it("checks out the PR head without persisted credentials", () => {
    const checkout = stepsOf(build).find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.ref).toBe(HEAD_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("exports, stamps, scans, checks credentials, then uploads dist with hidden files", () => {
    const runs = runSteps(build).map((step) => step.run ?? "");
    const exportAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm export:web"),
    );
    const stampAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("preview.mjs stamp"),
    );
    const scanAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm bundle:scan"),
    );
    const credsAt = stepIndex(build, (step) =>
      (step.run ?? "").includes("pnpm credentials:check"),
    );
    const uploadAt = stepIndex(build, (step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(
      runs.some((run) => run.includes("pnpm install --frozen-lockfile")),
    ).toBe(true);
    expect(exportAt).toBeGreaterThan(-1);
    expect(stampAt).toBeGreaterThan(exportAt);
    expect(scanAt).toBeGreaterThan(stampAt);
    expect(credsAt).toBeGreaterThan(scanAt);
    expect(uploadAt).toBeGreaterThan(credsAt);

    const stampStep = stepsOf(build)[stampAt];
    expect(stampStep?.run).toContain("apps/app/dist");
    expect(stampStep?.env?.HEAD_SHA).toBe(HEAD_REF);

    const upload = stepsOf(build)[uploadAt];
    expect(upload?.with?.path).toBe("apps/app/dist");
    expect(upload?.with?.["include-hidden-files"]).toBe(true);
    expect(upload?.with?.["if-no-files-found"]).toBe("error");
    expect(upload?.with?.["retention-days"]).toBe(1);
  });
});

describe("web-preview.yml deploy job", () => {
  const deploy = jobs.deploy as Job;

  it("needs build", () => {
    const needs = deploy.needs;
    expect(Array.isArray(needs) ? needs : [needs]).toContain("build");
  });

  it("checks out the PR head, installs only the preview tool, and downloads dist", () => {
    const checkout = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.ref).toBe(HEAD_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);

    const install = runSteps(deploy).find((step) =>
      (step.run ?? "").includes("pnpm install"),
    );
    expect(install?.run).toContain("--frozen-lockfile");
    expect(install?.run).toContain("--filter @guia-la/web-preview");

    const download = stepsOf(deploy).find((step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download?.uses).toBe(
      "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333",
    );
    expect(download?.with?.path).toBe("apps/app/dist");

    const buildUpload = stepsOf(jobs.build as Job).find((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(download?.with?.name).toBe(buildUpload?.with?.name);
  });

  it("fails closed without the Cloudflare env names before deploying", () => {
    const requireStep = runSteps(deploy).find((step) =>
      (step.run ?? "").includes("scripts/require-env.sh"),
    );
    expect(requireStep?.run).toContain("CLOUDFLARE_API_TOKEN");
    expect(requireStep?.run).toContain("CLOUDFLARE_ACCOUNT_ID");
    expect(requireStep?.env?.CLOUDFLARE_API_TOKEN).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    );
    expect(requireStep?.env?.CLOUDFLARE_ACCOUNT_ID).toBe(
      "${{ vars.CLOUDFLARE_ACCOUNT_ID }}",
    );

    const deployAt = stepIndex(
      deploy,
      (step) => step.run === "node tools/web-preview/preview.mjs deploy",
    );
    const requireAt = stepIndex(
      deploy,
      (step) => step.run === requireStep?.run,
    );
    expect(deployAt).toBeGreaterThan(requireAt);
    expect(deployAt).toBeGreaterThan(-1);

    const deployStep = stepsOf(deploy)[deployAt];
    expect(deployStep?.env?.PR_NUMBER).toBe(
      "${{ github.event.pull_request.number }}",
    );
    expect(deployStep?.env?.HEAD_SHA).toBe(HEAD_REF);
  });

  it("puts the token only in the env of the steps that need it", () => {
    const withToken = stepsOf(deploy).filter((step) =>
      Object.values(step.env ?? {}).some((value) =>
        String(value).includes("secrets.CLOUDFLARE_API_TOKEN"),
      ),
    );
    expect(withToken.map((step) => step.run)).toEqual([
      expect.stringContaining("scripts/require-env.sh"),
      "node tools/web-preview/preview.mjs deploy",
    ]);
    for (const step of runSteps(deploy)) {
      expect(step.run ?? "").not.toContain("secrets.");
    }
  });
});

describe("web-preview.yml remove job", () => {
  const remove = jobs.remove as Job;

  it("checks out the PR head, installs only the preview tool, and removes the preview", () => {
    const checkout = stepsOf(remove).find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.ref).toBe(HEAD_REF);
    expect(checkout?.with?.["persist-credentials"]).toBe(false);

    const runs = runSteps(remove).map((step) => step.run ?? "");
    expect(
      runs.some(
        (run) =>
          run.includes("pnpm install --frozen-lockfile") &&
          run.includes("--filter @guia-la/web-preview"),
      ),
    ).toBe(true);
    expect(runs).toContain("node tools/web-preview/preview.mjs remove");

    const removeStep = runSteps(remove).find(
      (step) => step.run === "node tools/web-preview/preview.mjs remove",
    );
    expect(removeStep?.env?.PR_NUMBER).toBe(
      "${{ github.event.pull_request.number }}",
    );
    expect(removeStep?.env?.CLOUDFLARE_API_TOKEN).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN }}",
    );
  });
});

describe("web-preview.yml action hygiene", () => {
  it("pins every action to a full SHA already used in ci.yml, plus the named download action", () => {
    const ciRaw = readFileSync(
      join(root, ".github", "workflows", "ci.yml"),
      "utf8",
    );
    const ciShas = new Set(
      [...ciRaw.matchAll(/@([0-9a-f]{40})\b/g)].map((match) => match[1]),
    );
    const allowed = new Set([
      ...ciShas,
      "9000827ccba6bdab643e8b6fd33ac0654aef8333",
    ]);
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        if (step.uses !== undefined) {
          expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
          expect(allowed.has(step.uses.split("@")[1] ?? "")).toBe(true);
        }
      }
    }
  });

  it("never interpolates an expression inside a run script", () => {
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        expect(step.run ?? "").not.toContain("${{");
      }
    }
  });

  it("never persists checkout credentials", () => {
    for (const job of Object.values(jobs)) {
      for (const step of stepsOf(job)) {
        if (step.uses?.startsWith("actions/checkout@")) {
          expect(step.with?.["persist-credentials"]).toBe(false);
        }
      }
    }
  });
});

describe("wrangler.jsonc and package.json", () => {
  it("configures only the preview worker with static assets", () => {
    // wrangler.jsonc is JSONC (prettier adds a trailing comma), which
    // JSON.parse rejects; YAML parses the same subset.
    const config = parseYaml(
      readFileSync(join(import.meta.dirname, "wrangler.jsonc"), "utf8"),
    ) as Record<string, unknown>;
    expect(Object.keys(config).sort()).toEqual(
      [
        "assets",
        "compatibility_date",
        "name",
        "preview_urls",
        "previews",
        "workers_dev",
      ].sort(),
    );
    expect(config.name).toBe("guia-la-preview");
    expect(config.compatibility_date).toBe("2026-12-01");
    expect(config.workers_dev).toBe(true);
    expect(config.preview_urls).toBe(true);
    expect(config.previews).toEqual({});
    expect(config.assets).toEqual({
      directory: "../../apps/app/dist",
      html_handling: "auto-trailing-slash",
      not_found_handling: "none",
    });
  });

  it("pins wrangler exactly and adds no other dependency", () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, "package.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(pkg.name).toBe("@guia-la/web-preview");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    expect(pkg.devDependencies).toEqual({ wrangler: "4.173.1" });
    expect(pkg.dependencies).toBeUndefined();
  });
});
