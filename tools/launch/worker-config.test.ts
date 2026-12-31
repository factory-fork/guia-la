// What the launch commands write so `cf` can build and deploy the Worker.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

import {
  JOBS_OFF,
  WEATHER_CRON,
  WEATHER_JOB,
} from "../../apps/api/src/ingest/cron";
import { cfConfig, wranglerBuildConfig, writeCfConfig } from "./worker-config";

const activation = vi.hoisted(() => ({ weather: "off" }));
vi.mock("./activation.ts", () => ({
  get weatherActivation() {
    return activation.weather;
  },
}));

const scratch = mkdtempSync(join(tmpdir(), "cf-config-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const settings = {
  env: "test" as const,
  siteDir: join(scratch, "site"),
  databaseId: "00000000-0000-4000-8000-000000000001",
  build: { commit: "abc123", builtAt: "2026-12-27T10:00:00.000Z" },
};

describe("the generated cf configuration", () => {
  it("configures the Worker, its D1 binding and its assets", () => {
    const config = cfConfig(settings);
    expect(config.worker.name).toBe("guia-la-test");
    expect(config.worker.compatibilityDate).toBe("2026-07-01");
    expect(config.worker.workersDev).toBe(true);
    expect(config.worker.previewUrls).toBe(false);
    expect(config.worker.observability).toEqual({ enabled: false });
    expect(config.worker.assets).toEqual({
      htmlHandling: "drop-trailing-slash",
      notFoundHandling: "404-page",
      runWorkerFirst: ["/v1/*"],
    });
    expect(config.worker.env.DB).toEqual({
      type: "d1",
      name: "guia-la-test",
      id: settings.databaseId,
    });
    expect(config.worker.domains).toBeUndefined();
    expect(
      cfConfig({ ...settings, domain: "example.org" }).worker.domains,
    ).toEqual(["example.org"]);
  });

  it("names the weather job and its cron only while the weather is on", () => {
    activation.weather = WEATHER_JOB;
    const on = cfConfig(settings).worker;
    expect(on.env.SCHEDULED_JOBS).toEqual({ type: "text", value: WEATHER_JOB });
    expect(on.triggers).toEqual([
      { type: "scheduled", schedule: WEATHER_CRON },
    ]);
    activation.weather = JOBS_OFF;
    const off = cfConfig(settings).worker;
    expect(off.env.SCHEDULED_JOBS).toEqual({ type: "text", value: JOBS_OFF });
    expect(off.triggers).toEqual([]);
  });

  it("records the build info and asset directory for the delegated build", () => {
    expect(wranglerBuildConfig(settings)).toEqual({
      define: {
        __BUILD_INFO__: JSON.stringify(settings.build),
      },
      assetsDirectory: settings.siteDir,
    });
  });

  it("writes the config and package files cf needs in the launch directory", () => {
    const dir = writeCfConfig(settings, join(scratch, "out"));
    expect(readFileSync(join(dir, "cloudflare.config.ts"), "utf8")).toContain(
      "guia-la-test",
    );
    expect(readFileSync(join(dir, "wrangler.config.ts"), "utf8")).toContain(
      "assetsDirectory",
    );
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(pkg.type).toBe("module");
    expect(pkg.dependencies.wrangler).toBeTruthy();
  });
});
