import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { themePresets } from "../../packages/ui/src/theme/presets";

import {
  buildManifest,
  createManifest,
  renderIconPng,
  resolveDestinationId,
} from "./build-manifest.mjs";
import { buildWorker } from "./build-sw.mjs";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];
const ORIGIN = "https://guide.example.org";

function readPngHeader(buffer: Buffer) {
  expect(buffer.subarray(0, 8)).toEqual(PNG_SIGNATURE);
  expect(buffer.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
  };
}

let dist: string;

function write(file: string, content: string) {
  const path = join(dist, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), "guia-manifest-"));
  write("index.html", "home");
  for (const locale of LOCALES) {
    write(`${locale}/places/index.html`, `${locale} list`);
  }
  write("_expo/static/js/web/entry-1.js", "app");
  write("fonts/brand.woff2", "font");
});

afterEach(() => {
  rmSync(dist, { recursive: true, force: true });
});

describe("build-manifest", () => {
  it("resolves destination ids from APP_VARIANT or explicit id and rejects invalid ones", () => {
    expect(resolveDestinationId({ destinationId: "serra" })).toBe("serra");
    expect(resolveDestinationId({ env: { APP_VARIANT: "serra-web" } })).toBe(
      "serra",
    );
    expect(resolveDestinationId({ env: { APP_VARIANT: "flagship" } })).toBe(
      "cotijuba",
    );
    expect(resolveDestinationId({ env: {} })).toBe("cotijuba");
    expect(() =>
      resolveDestinationId({ env: { APP_VARIANT: "unknown-web" } }),
    ).toThrow(/APP_VARIANT/);
    expect(() => resolveDestinationId({ destinationId: "unknown" })).toThrow(
      /destination/,
    );
  });

  it("creates standalone manifests with each destination's name, start URL, and theme tokens", () => {
    const cotijuba = createManifest("cotijuba");
    expect(cotijuba).toMatchObject({
      name: "Cotijuba",
      short_name: "Cotijuba",
      id: "/",
      start_url: "/pt-BR",
      scope: "/",
      display: "standalone",
      theme_color: themePresets.cotijuba.colors.light.primary,
      background_color: themePresets.cotijuba.colors.light.background,
    });
    expect(cotijuba.icons).toEqual([
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);

    const serra = createManifest("serra");
    expect(serra).toMatchObject({
      name: "Serra Vidraça",
      short_name: "Serra",
      start_url: "/pt-BR",
      scope: "/",
      display: "standalone",
      theme_color: themePresets.serra.colors.light.primary,
      background_color: themePresets.serra.colors.light.background,
    });
    expect(serra.theme_color).not.toBe(cotijuba.theme_color);
  });

  it("generates deterministic, valid, distinct PNG icons per destination", () => {
    const cotijuba192a = renderIconPng("cotijuba", 192);
    const cotijuba192b = renderIconPng("cotijuba", 192);
    const serra192 = renderIconPng("serra", 192);

    expect(readPngHeader(cotijuba192a)).toEqual({
      width: 192,
      height: 192,
      bitDepth: 8,
      colorType: 2,
    });
    expect(cotijuba192a.equals(cotijuba192b)).toBe(true);
    expect(cotijuba192a.equals(serra192)).toBe(false);
    expect(readPngHeader(renderIconPng("cotijuba", 180))).toMatchObject({
      width: 180,
      height: 180,
    });
    expect(readPngHeader(renderIconPng("serra", 512))).toMatchObject({
      width: 512,
      height: 512,
    });
  });

  it("writes manifest.webmanifest and all three icons and includes them in the offline worker", () => {
    const written = buildManifest(dist, { destinationId: "cotijuba" });
    expect(written.destinationId).toBe("cotijuba");

    const parsed = JSON.parse(
      readFileSync(join(dist, "manifest.webmanifest"), "utf8"),
    );
    expect(parsed.display).toBe("standalone");
    expect(parsed.name).toBe("Cotijuba");

    for (const [file, size] of [
      ["icons/icon-192.png", 192],
      ["icons/icon-512.png", 512],
      ["icons/apple-touch-icon.png", 180],
    ] as const) {
      const png = readFileSync(join(dist, file));
      expect(readPngHeader(png)).toMatchObject({ width: size, height: size });
    }

    const plan = buildWorker(dist);
    expect(plan.core).toContain("/manifest.webmanifest");
    expect(plan.core).toContain("/icons/icon-192.png");
    expect(plan.core).toContain("/icons/icon-512.png");
    expect(plan.core).toContain("/icons/apple-touch-icon.png");
  });

  it("handles apply-update messages via skipWaiting and serves manifest and icons offline", async () => {
    buildManifest(dist, { destinationId: "cotijuba" });
    buildWorker(dist);

    const handlers = new Map<string, (event: unknown) => void>();
    const stores = new Map<string, Map<string, Response>>();
    let skipped = false;

    const getStore = (name: string) => {
      let store = stores.get(name);
      if (!store) {
        store = new Map();
        stores.set(name, store);
      }
      return store;
    };

    const files = new Map<string, Response>([
      ["/", new Response("home")],
      ["/_expo/static/js/web/entry-1.js", new Response("app")],
      ["/fonts/brand.woff2", new Response("font")],
      [
        "/manifest.webmanifest",
        new Response(readFileSync(join(dist, "manifest.webmanifest"), "utf8")),
      ],
      [
        "/icons/icon-192.png",
        new Response(readFileSync(join(dist, "icons/icon-192.png"))),
      ],
      [
        "/icons/icon-512.png",
        new Response(readFileSync(join(dist, "icons/icon-512.png"))),
      ],
      [
        "/icons/apple-touch-icon.png",
        new Response(readFileSync(join(dist, "icons/apple-touch-icon.png"))),
      ],
    ]);

    let online = true;
    const netFetch = async (input: string | Request) => {
      if (!online) throw new TypeError("offline");
      const url = new URL(
        typeof input === "string" ? input : input.url,
        ORIGIN,
      );
      return (
        files.get(url.pathname)?.clone() ?? new Response("", { status: 404 })
      );
    };

    runInNewContext(readFileSync(join(dist, "sw.js"), "utf8"), {
      self: {
        location: new URL(ORIGIN),
        registration: { installing: null, waiting: null },
        addEventListener: (name: string, fn: (event: unknown) => void) =>
          handlers.set(name, fn),
        skipWaiting: async () => {
          skipped = true;
        },
        clients: { claim: async () => {}, matchAll: async () => [] },
      },
      caches: {
        keys: async () => [...stores.keys()],
        open: async (name: string) => {
          const store = getStore(name);
          return {
            match: async (input: string | Request) => {
              const key = new URL(
                typeof input === "string" ? input : input.url,
                ORIGIN,
              ).href;
              return store.get(key)?.clone();
            },
            put: async (input: string | Request, response: Response) => {
              const key = new URL(
                typeof input === "string" ? input : input.url,
                ORIGIN,
              ).href;
              store.set(key, response);
            },
            delete: async () => true,
            keys: async () => [...store.keys()].map((url) => new Request(url)),
            add: async (path: string) => {
              const response = await netFetch(path);
              if (!response.ok) throw new Error(path);
              store.set(new URL(path, ORIGIN).href, response);
            },
            addAll: async (paths: string[]) => {
              for (const path of paths) {
                const response = await netFetch(path);
                if (!response.ok) throw new Error(path);
                store.set(new URL(path, ORIGIN).href, response);
              }
            },
          };
        },
        delete: async (name: string) => stores.delete(name),
        match: async (input: string | Request) => {
          const key = new URL(
            typeof input === "string" ? input : input.url,
            ORIGIN,
          ).href;
          for (const store of stores.values()) {
            const hit = store.get(key);
            if (hit) return hit.clone();
          }
          return undefined;
        },
      },
      fetch: netFetch,
      Request,
      Headers,
      Response,
      URL,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });

    // Simulate an existing installation so install() does NOT call skipWaiting().
    getStore("guia-core-previous");

    let work: Promise<unknown> = Promise.resolve();
    handlers.get("install")!({
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    });
    await work;
    expect(skipped).toBe(false);

    // User accepts the update notice: worker receives apply-update.
    work = Promise.resolve();
    handlers.get("message")!({
      data: { type: "apply-update" },
      ports: [],
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    });
    await work;
    expect(skipped).toBe(true);

    // Offline requests for manifest and icon are served from CORE.
    online = false;
    for (const path of ["/manifest.webmanifest", "/icons/icon-192.png"]) {
      let answer: Promise<Response> | null = null;
      handlers.get("fetch")!({
        request: {
          url: new URL(path, ORIGIN).href,
          mode: "cors",
          method: "GET",
          headers: new Headers(),
        },
        respondWith: (promise: Promise<Response>) => (answer = promise),
        waitUntil: () => {},
      });
      expect(answer, path).not.toBeNull();
      const response = await answer!;
      expect(response.status, path).toBe(200);
    }
  });
});
