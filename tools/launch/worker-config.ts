// The Worker that serves the site and the API together, on Cloudflare's free
// plan: site files come straight from static assets and only /v1/* runs code.
// The same settings run locally, on the test site and on the live site; the
// name, the database and the domain are all that differ.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const repoRoot = join(import.meta.dirname, "../..");
export const buildRoot = join(import.meta.dirname, "dist");

export type LaunchEnv = "local" | "test" | "live";

/** The Worker and its database share one name per environment. */
export const nameFor = (env: LaunchEnv): string => `guia-la-${env}`;

export interface BuildInfo {
  commit: string;
  builtAt: string;
}

export interface WorkerSettings {
  env: LaunchEnv;
  /** The prepared site (site.ts). */
  siteDir: string;
  /** D1's own id. Wrangler ignores it for a local database. */
  databaseId: string;
  build: BuildInfo;
  /** Connect this domain on deploy. Absent leaves domains alone. */
  domain?: string;
}

/** The generated Wrangler configuration, as an object. */
export function workerConfig(settings: WorkerSettings) {
  const { env, siteDir, databaseId, build, domain } = settings;
  return {
    name: nameFor(env),
    main: join(repoRoot, "apps/api/src/index.ts"),
    // The date the workerd smoke runs under (tools/d1-parity).
    compatibility_date: "2026-07-01",
    workers_dev: true,
    preview_urls: false,
    // Request logs hold visitor IP addresses, and the guide keeps none.
    observability: { enabled: false },
    define: { __BUILD_INFO__: JSON.stringify(build) },
    assets: {
      directory: siteDir,
      // The site links to /en/places, never /en/places/: serve it there
      // without a redirect.
      html_handling: "drop-trailing-slash",
      not_found_handling: "404-page",
      run_worker_first: ["/v1/*"],
    },
    d1_databases: [
      {
        binding: "DB",
        database_name: nameFor(env),
        database_id: databaseId,
        migrations_dir: join(repoRoot, "packages/db/drizzle"),
      },
    ],
    ...(domain === undefined
      ? {}
      : { routes: [{ pattern: domain, custom_domain: true }] }),
  };
}

/** The `cloudflare.config.ts` that `cf` reads (plain object: no local `cf` install needed). */
export function cfConfig(settings: WorkerSettings) {
  const { env, databaseId, domain } = settings;
  return {
    worker: {
      name: nameFor(env),
      entrypoint: join(repoRoot, "apps/api/src/index.ts"),
      compatibilityDate: "2026-07-01",
      workersDev: true,
      previewUrls: false,
      observability: { enabled: false },
      assets: {
        htmlHandling: "drop-trailing-slash",
        notFoundHandling: "404-page",
        runWorkerFirst: ["/v1/*"],
      },
      env: {
        DB: { type: "d1", name: nameFor(env), id: databaseId },
      },
      ...(domain === undefined ? {} : { domains: [domain] }),
    },
  };
}

/** Build settings for the Wrangler bundler that `cf` delegates to. */
export function wranglerBuildConfig(settings: WorkerSettings) {
  return {
    define: { __BUILD_INFO__: JSON.stringify(settings.build) },
    assetsDirectory: settings.siteDir,
  };
}

/**
 * Write the config and package files `cf` needs into `dir`, and return `dir`.
 * `cf` finds the installed Cloudflare build tool through `package.json` and
 * `node_modules`; the Worker build itself is delegated to that tool.
 */
export function writeCfConfig(settings: WorkerSettings, dir: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "cloudflare.config.ts"),
    `export default ${JSON.stringify(cfConfig(settings), null, 2)};\n`,
  );
  writeFileSync(
    join(dir, "wrangler.config.ts"),
    [
      'import { defineWranglerConfig } from "wrangler/experimental-config";',
      "",
      `export default defineWranglerConfig(${JSON.stringify(wranglerBuildConfig(settings), null, 2)});`,
      "",
    ].join("\n"),
  );
  const wranglerDir = join(repoRoot, "tools/web-preview/node_modules/wrangler");
  const version = (
    JSON.parse(readFileSync(join(wranglerDir, "package.json"), "utf8")) as {
      version: string;
    }
  ).version;
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: `guia-la-launch-${settings.env}`,
        private: true,
        type: "module",
        dependencies: { wrangler: version },
      },
      null,
      2,
    ) + "\n",
  );
  const link = join(dir, "node_modules");
  if (!existsSync(link)) {
    symlinkSync(join(repoRoot, "tools/web-preview/node_modules"), link, "dir");
  }
  return dir;
}
