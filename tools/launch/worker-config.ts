// The Worker that serves the site and the API together, on Cloudflare's free
// plan: site files come straight from static assets and only /v1/* runs code.
// The same settings run locally, on the test site and on the live site; the
// name, the database, the domain and the schedule are all that differ. The
// schedule is the hourly weather cron, and only on the test and the live site
// and only while the owner has the weather on (activation.ts).
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { JOBS_OFF, WEATHER_CRON } from "../../apps/api/src/ingest/cron.ts";
import { weatherActivation, type WeatherActivation } from "./activation.ts";

export const repoRoot = join(import.meta.dirname, "../..");
export const buildRoot = join(import.meta.dirname, "dist");

export type LaunchEnv = "local" | "test" | "live";

/** The Worker and its database share one name per environment. */
export const nameFor = (env: LaunchEnv): string => `guia-la-${env}`;

/** The weather of one site: the local site never asks, whatever is activated. */
export const weatherFor = (env: LaunchEnv): WeatherActivation =>
  env === "local" ? JOBS_OFF : weatherActivation;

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
  const weather = weatherFor(env);
  return {
    name: nameFor(env),
    main: join(repoRoot, "apps/api/src/index.ts"),
    // The date the workerd smoke runs under (tools/d1-parity).
    compatibility_date: "2026-07-01",
    workers_dev: true,
    preview_urls: false,
    // Request logs hold visitor IP addresses, and the guide keeps none.
    observability: { enabled: false },
    // Which scheduled job the API may start on this site (ingest/cron.ts):
    // the one this value names, and no other. A launched site names the
    // weather provider only where the owner has the weather on, and no launch
    // ever names the tide job (TIDE_JOB there), whose provider makes tides up.
    // So even if the tide cron arrived, the API would refuse it.
    vars: { SCHEDULED_JOBS: weather },
    // An empty list goes with every deploy too: Wrangler sends it as "remove
    // all", which takes away a cron that an earlier launch left. A weather
    // cron that outlives the weather being on anyway, because going back to
    // an earlier version keeps the cron, is refused by the API
    // (apps/api/src/index.ts).
    triggers: { crons: weather === JOBS_OFF ? [] : [WEATHER_CRON] },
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

/** The `cloudflare.config.ts` that `cf` reads (plain object: no local `cf` import needed). */
export function cfConfig(settings: WorkerSettings) {
  const base = workerConfig(settings);
  const db = base.d1_databases[0] ?? {
    binding: "DB",
    database_name: nameFor(settings.env),
    database_id: settings.databaseId,
  };
  return {
    worker: {
      name: base.name,
      entrypoint: base.main,
      compatibilityDate: base.compatibility_date,
      workersDev: base.workers_dev,
      previewUrls: base.preview_urls,
      observability: base.observability,
      assets: {
        htmlHandling: base.assets.html_handling,
        notFoundHandling: base.assets.not_found_handling,
        runWorkerFirst: base.assets.run_worker_first,
      },
      env: {
        DB: { type: "d1", name: db.database_name, id: db.database_id },
        SCHEDULED_JOBS: { type: "text", value: base.vars.SCHEDULED_JOBS },
      },
      triggers: base.triggers.crons.map((schedule) => ({
        type: "scheduled",
        schedule,
      })),
      ...(settings.domain === undefined ? {} : { domains: [settings.domain] }),
    },
  };
}

/** Build settings for the Wrangler bundler that `cf` delegates to. */
export function wranglerBuildConfig(settings: WorkerSettings) {
  const base = workerConfig(settings);
  return {
    define: base.define,
    assetsDirectory: base.assets.directory,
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
