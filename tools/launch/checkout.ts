// The commit marker recorded in the deployed Worker's __BUILD_INFO__.
// A dirty checkout gets a fresh marker on every launch so checkSite waits for
// this deployment, not an earlier one with the same commit.
import { run } from "./build.ts";

export function checkout() {
  return {
    commit: run("git", ["rev-parse", "HEAD"]).trim(),
    changed: run("git", ["status", "--porcelain"]).trim() !== "",
  };
}

export function commitMarker(
  commit: string,
  changed: boolean,
  at = new Date(),
): string {
  return changed
    ? `${commit}-changed-${at.toISOString().replace(/[-:.TZ]/g, "")}`
    : commit;
}
