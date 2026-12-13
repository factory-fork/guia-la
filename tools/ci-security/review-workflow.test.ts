import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(
  readFileSync(
    new URL("../../.github/workflows/review.yml", import.meta.url),
    "utf8",
  ),
);
const steps = workflow.jobs.review.steps as {
  id?: string;
  name: string;
  run?: string;
  if?: string;
  uses?: string;
  env?: Record<string, string>;
}[];

describe("RevEngine workflow", () => {
  it("authorizes the PR author separately before releasing the review inputs", () => {
    const gate = steps.find((step) => step.id === "ask")!.run!;
    expect(gate).toContain(".user.type");
    expect(gate).toContain(".user.login");
    expect(gate).toContain("collaborators/$author/permission");
    expect(gate.indexOf('case "$author_permission"')).toBeGreaterThan(
      gate.indexOf("collaborators/$author/permission"),
    );
    expect(gate.indexOf('case "$author_permission"')).toBeLessThan(
      gate.indexOf('echo "run=true"'),
    );
  });

  it("supplies a read-only PR snapshot to the review without an actions checkout", () => {
    expect(
      steps.some((step) => step.uses?.startsWith("actions/checkout@")),
    ).toBe(false);
    const snapshot = steps.find(
      (step) => step.name === "Prepare PR review data",
    )!;
    const review = steps.find((step) => step.name === "Review")!;
    expect(snapshot.if).toBe("steps.ask.outputs.run == 'true'");
    expect(snapshot.run).toContain('read-tree "$HEAD"');
    expect(snapshot.run).toContain("checkout-index");
    expect(snapshot.run).toContain("--no-ext-diff --no-textconv");
    expect(snapshot.env).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
    expect(review.if).toBe(snapshot.if);
    expect(review.run).toContain("rev-engine-prime/repo:/work/repo:ro");
    expect(review.run).toContain("rev-engine-prime/pr:/work/pr:ro");
    expect(review.run).not.toContain("GITHUB_TOKEN");
  });
});
