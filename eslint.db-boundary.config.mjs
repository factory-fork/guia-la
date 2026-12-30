// `pnpm lint:db-boundary`: only db-boundary/no-raw-db, nothing else.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import dbBoundary from "./tools/eslint-rules/db-boundary.config.mjs";

// The globs below are repository paths, wherever ESLint is started from.
const ROOT = dirname(fileURLToPath(import.meta.url));

const configs = defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/coverage/",
    "**/.expo/",
    ".worktrees/",
    "apps/app/assets/",
    "apps/app/public/map/",
    "apps/app/.rnstorybook/storybook.requires.ts",
  ]),
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: { parser: tseslint.parser },
  },
  ...dbBoundary,
);

export default configs.map((config) => ({ basePath: ROOT, ...config }));
