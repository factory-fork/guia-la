#!/usr/bin/env node
// pnpm launch:measure — processing time per API request and per run of the
// hourly weather job, on this computer.
//
// Cloudflare's free plan stops a Worker that keeps using more than 10 ms of
// CPU time per request, and gives a cron run the same 10 ms. This runs the
// launch bundle in workerd, Cloudflare's own runtime, and reads the runtime's
// CPU time from the kernel around many requests and cron runs. That total
// also holds the local HTTP server and the database engine, which Cloudflare
// does not charge to the run, so it is an upper bound for this computer.
// Cloudflare's machines differ: measure again there.
//
// Each line gives the mean of many runs in a runtime that is warm, and the
// first run of a fresh one. The second matters for the weather: a job that
// runs once an hour may start fresh nearly every time.
//
// The weather job gets the recorded Open-Meteo answer, moved to today, so
// nothing leaves this computer. It runs once before the measuring, so that the
// weather request has a forecast to answer with. Name lines to measure only those, as in
// `pnpm launch:measure "no job" "weather cron"`. The line `weather` is the
// request for the forecast; `weather cron` is the hourly run that stores it.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, cpus, tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";

import { WEATHER_CRON, WEATHER_JOB } from "../../apps/api/src/ingest/cron.ts";
import recorded from "../../apps/api/test/fixtures/open-meteo-forecast.json" with { type: "json" };
import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { contentSql } from "./content-sql.ts";
import { sampleContent } from "./sample-content.ts";
import { repoRoot } from "./worker-config.ts";
import { runWrangler, writeConfig } from "./wrangler.ts";

interface Runtime {
  ready: Promise<URL>;
  getD1Database(name: string): Promise<{
    prepare(sql: string): {
      run(): Promise<unknown>;
      first<T>(): Promise<T | null>;
    };
  }>;
  getWorker(): Promise<{
    scheduled(event: {
      cron: string;
      scheduledTime: Date;
    }): Promise<{ outcome: string }>;
  }>;
  dispose(): Promise<void>;
}
// Installed for tools/d1-parity only.
const { Miniflare, Response: LocalResponse } = createRequire(
  join(repoRoot, "tools/d1-parity/package.json"),
)("miniflare") as {
  Miniflare: new (options: object) => Runtime;
  Response: typeof Response;
};

const API = "/v1/destinations/cotijuba";
const ROUTES = {
  "no database": "/v1/meta/build",
  destination: API,
  "next boats": `${API}/boats/next`,
  "boat timetable": `${API}/boats/schedules`,
  "moto-taxi list": `${API}/services`,
  "places list": `${API}/places`,
  "one place": `${API}/places/praia-da-ponta-norte`,
  tides: `${API}/tides`,
  weather: `${API}/weather`,
};
const REQUESTS = 400;
const FRESH_STARTS = 8;
const LIMIT_MS = 10;
const wanted = process.argv.slice(2);

const scratch = mkdtempSync(join(tmpdir(), "launch-measure-"));
const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
if (!parsed.ok) throw new Error(parsed.error.message);
const sql = contentSql(parsed.value, "local");

const config = writeConfig(
  {
    env: "local",
    siteDir: scratch,
    databaseId: "local",
    build: { commit: "measure", builtAt: new Date().toISOString() },
  },
  scratch,
);
const bundleDir = join(scratch, "bundle");
await runWrangler(["deploy", "--dry-run", "-c", config, "--outdir", bundleDir]);
const script = readFileSync(join(bundleDir, "index.js"), "utf8");
const { vars } = JSON.parse(readFileSync(config, "utf8")) as {
  vars: Record<string, string>;
};
// This runtime may start the weather job, or the weather run could not be
// measured; the local site's own settings (worker-config.ts) may not. This
// activates nothing: the outbound service below answers every request with
// the recorded forecast, so nothing leaves this computer.
const bindings = { ...vars, SCHEDULED_JOBS: WEATHER_JOB };

/** The recorded answer, moved by whole days so that it starts today in Belem. */
function answerForToday(): string {
  const DAY_MS = 86_400_000;
  const { hourly, daily, ...rest } = recorded.answer;
  const today = Math.floor((Date.now() - 3 * 3_600_000) / DAY_MS) * DAY_MS;
  const shift = today - Date.parse(daily.time[0]!);
  // "2026-12-28" or "2026-12-28T16:00".
  const move = (text: string) =>
    new Date(Date.parse(text.slice(0, 10)) + shift).toISOString().slice(0, 10) +
    text.slice(10);
  return JSON.stringify({
    ...rest,
    hourly: { ...hourly, time: hourly.time.map(move) },
    daily: {
      ...daily,
      time: daily.time.map(move),
      sunrise: daily.sunrise.map(move),
      sunset: daily.sunset.map(move),
    },
  });
}
const forecast = answerForToday();
/** How often the job asked for a forecast; every run must ask once. */
let asked = 0;

/** The workerd processes this process started. */
function runtimePids(): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map(Number)
    .filter((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const [, parent] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        return stat.includes("(workerd)") && Number(parent) === process.pid;
      } catch {
        return false;
      }
    });
}

/** CPU milliseconds a process has used so far, all threads. */
function cpuMs(pid: number): number {
  let nanoseconds = 0;
  for (const thread of readdirSync(`/proc/${pid}/task`)) {
    const stat = readFileSync(`/proc/${pid}/task/${thread}/schedstat`, "utf8");
    nanoseconds += Number(stat.split(" ")[0]);
  }
  return nanoseconds / 1e6;
}

async function start() {
  const mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-07-01",
    cf: false,
    d1Databases: { DB: "measure" },
    d1Persist: join(scratch, "d1"),
    bindings,
    // The job logs a line per run, which would bury the table.
    handleRuntimeStdio: (stdout: Readable, stderr: Readable) => {
      stdout.resume();
      stderr.on("data", (text) => process.stderr.write(text));
    },
    outboundService: () => {
      asked += 1;
      return new LocalResponse(forecast, {
        headers: { "content-type": "application/json" },
      });
    },
  });
  const origin = (await mf.ready).origin;
  const [pid] = runtimePids();
  if (pid === undefined) throw new Error("workerd is not running");
  const get = async (path: string) => {
    const res = await fetch(origin + path);
    const body = await res.text();
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return body;
  };
  const worker = await mf.getWorker();
  const fire = async (cron: string) => {
    const { outcome } = await worker.scheduled({
      cron,
      scheduledTime: new Date(),
    });
    if (outcome !== "ok") throw new Error(`cron ${cron} ended ${outcome}`);
  };
  return { mf, pid, get, fire };
}

const setup = await start();
const db = await setup.mf.getD1Database("DB");
const migrations = join(repoRoot, "packages/db/drizzle");
for (const name of readdirSync(migrations)
  .filter((n) => n.endsWith(".sql"))
  .sort()) {
  const text = readFileSync(join(migrations, name), "utf8");
  for (const statement of text.split("--> statement-breakpoint")) {
    if (statement.trim()) await db.prepare(statement).run();
  }
}
for (const statement of sql.split(";\n")) {
  if (statement.trim()) await db.prepare(statement).run();
}
// The forecast that the weather request reads, stored before anything is timed.
await setup.fire(WEATHER_CRON);
await setup.mf.dispose();

console.log(
  `launch: ${cpus()[0]?.model ?? "unknown CPU"}, ${availableParallelism()} cores, Node ${process.version}`,
);
console.log(
  "route                 warm ms/request   first request ms (median, worst)",
);
type Started = Awaited<ReturnType<typeof start>>;

/** Prints one line: CPU of `once` when warm, and as a fresh start's first. */
async function measure(
  label: string,
  once: (started: Started) => Promise<void>,
  after?: (started: Started) => Promise<void>,
) {
  if (wanted.length > 0 && !wanted.includes(label)) return;
  const first: number[] = [];
  let warm = 0;
  for (let run = 0; run < FRESH_STARTS; run++) {
    const started = await start();
    const { mf, pid } = started;
    const before = cpuMs(pid);
    await once(started);
    first.push(cpuMs(pid) - before);
    if (run === FRESH_STARTS - 1) {
      for (let i = 0; i < 50; i++) await once(started);
      const from = cpuMs(pid);
      for (let i = 0; i < REQUESTS; i++) await once(started);
      warm = (cpuMs(pid) - from) / REQUESTS;
    }
    await after?.(started);
    await mf.dispose();
  }
  first.sort((a, b) => a - b);
  console.log(
    `${label.padEnd(22)}${warm.toFixed(2).padStart(8)}${(first[first.length >> 1] ?? 0).toFixed(1).padStart(18)}${(first.at(-1) ?? 0).toFixed(1).padStart(8)}`,
  );
}

for (const [label, path] of Object.entries(ROUTES)) {
  await measure(label, async ({ get }) => {
    const body = await get(path);
    // "There is no forecast" is a much cheaper answer than a forecast.
    if (label === "weather" && !JSON.parse(body).data.data_available) {
      throw new Error("the weather request got no forecast");
    }
  });
}

console.log(
  `\nscheduled run, against ${LIMIT_MS} ms of CPU on the free plan\ncron                   warm ms/run       first run ms (median, worst)`,
);
// A cron that starts no job: what the runtime itself costs here.
await measure("no job", ({ fire }) => fire("0 0 1 1 *"));
let askedBefore = asked;
let lastStored = 0;
await measure(
  "weather cron",
  async ({ fire }) => {
    await fire(WEATHER_CRON);
    // Without this a run that failed early would look fast.
    if (asked !== ++askedBefore) throw new Error("the job didn't ask once");
  },
  async ({ mf }) => {
    const store = await mf.getD1Database("DB");
    const row = await store
      .prepare("SELECT status, fetched_at FROM weather_forecasts")
      .first<{ status: string; fetched_at: number }>();
    if (row?.status !== "ok" || row.fetched_at <= lastStored) {
      throw new Error("the job stored no forecast");
    }
    lastStored = row.fetched_at;
  },
);
console.log(
  "Upper bounds for this computer, not Cloudflare's figures: only a deployment gives those.",
);
rmSync(scratch, { recursive: true, force: true });
