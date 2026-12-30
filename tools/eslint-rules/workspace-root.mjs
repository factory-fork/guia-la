// Where the file under lint sits in the workspace. ESLint may be started from
// any directory (a package script, an editor, `eslint -c` inside a package),
// so `context.cwd` says where it was started, not where the file lives: a
// boundary rule classifies a file from the workspace root above the file.
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The workspace root above a path: the nearest directory with a
 * pnpm-workspace.yaml. Directory shape is no evidence of a root, so a nested
 * empty packages/ + apps/ pair cannot shadow the real one. Null when no
 * pnpm-workspace.yaml exists above the path.
 */
function workspaceRoot(start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * The absolute path of the file a rule context describes and the workspace
 * root above it. A relative filename is resolved against the invocation cwd;
 * a file with no pnpm-workspace.yaml above it keeps that cwd as its root.
 */
function locateImporter(context) {
  const file = path.isAbsolute(context.filename)
    ? context.filename
    : path.resolve(context.cwd ?? process.cwd(), context.filename);
  const root =
    workspaceRoot(path.dirname(file)) ?? context.cwd ?? process.cwd();
  return { file, root };
}

export { locateImporter };
