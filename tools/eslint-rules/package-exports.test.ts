// Manifest guard: a shared package must expose its source through an
// explicit root export map, and nothing else. Add one row per package as it
// gets sealed; each row checks the whole `exports` object, so a stray deep
// export fails here instead of leaking into another package's build.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

/** Package name -> manifest path and exact allowed exports map. */
const MANIFESTS: Record<
  string,
  { manifest: string; exports: Record<string, string> }
> = {
  "api-client": {
    manifest: "packages/api-client/package.json",
    exports: { ".": "./src/index.ts" },
  },
  contracts: {
    manifest: "packages/contracts/package.json",
    exports: { ".": "./src/index.ts" },
  },
  map: {
    manifest: "packages/map/package.json",
    exports: { ".": "./src/index.ts", "./view": "./src/view.ts" },
  },
  ui: {
    manifest: "packages/ui/package.json",
    exports: {
      ".": "./src/index.ts",
      "./theme/presets": "./src/theme/presets.ts",
    },
  },
  "widget-sdk": {
    manifest: "packages/widget-sdk/package.json",
    exports: { ".": "./src/index.ts" },
  },
};

const readManifest = (path: string) =>
  JSON.parse(readFileSync(resolve(ROOT, path), "utf8"));

describe.each(Object.entries(MANIFESTS))(
  "%s manifest",
  (name, { manifest, exports: expectedExports }) => {
    it(`${name} exports only its declared entry points`, () => {
      const { exports } = readManifest(manifest);

      expect(exports).toEqual(expectedExports);
      for (const target of Object.values(expectedExports)) {
        expect(existsSync(resolve(ROOT, "packages", name, target))).toBe(true);
      }
    });
  },
);
