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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pricedRouteAnswer } from "../../apps/api/test/priced-boat.test-helper";
import { buildWorker, pagePath } from "./build-sw.mjs";

const ORIGIN = "https://guide.example.org";
const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

class FakeCache {
  entries = new Map<string, Response>();
  constructor(private readonly net: Net) {}
  private key(input: string | Request) {
    return new URL(typeof input === "string" ? input : input.url, ORIGIN).href;
  }
  async match(input: string | Request) {
    return this.entries.get(this.key(input))?.clone();
  }
  async put(input: string | Request, response: Response) {
    this.entries.set(this.key(input), response);
  }
  async delete(input: string | Request) {
    return this.entries.delete(this.key(input));
  }
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async add(path: string) {
    const response = await this.net.fetch(path);
    if (!response.ok) throw new Error(path);
    await this.put(path, response);
  }
  async addAll(paths: string[]) {
    for (const path of paths) await this.add(path);
  }
}

class Net {
  online = true;
  /** Requests never settle: one bar of signal, and nothing comes through. */
  stuck = false;
  calls: Array<{ url: string; credentials?: string }> = [];
  answers = new Map<string, () => Response>();
  fetch = async (input: string | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
    this.calls.push({ url: url.href, credentials: init?.credentials });
    if (!this.online) throw new TypeError("offline");
    if (this.stuck) return new Promise<Response>(() => {});
    const answer = this.answers.get(url.href) ?? this.answers.get(url.pathname);
    return answer ? answer() : new Response("missing", { status: 404 });
  };
}

let dist: string;

function write(file: string, text: string) {
  const path = join(dist, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A page of the new site beside the old app: a reload loses its place. */
const mustStay = vi.fn();

/** Start the built worker against fakes and return its handlers. */
function start(net: Net, stores: Map<string, FakeCache>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const state = { skipped: false, claimed: false, reloaded: [] as string[] };
  const windows = [
    {
      url: `${ORIGIN}/mare`,
      navigate: async (url: string) => void state.reloaded.push(url),
    },
    { url: `${ORIGIN}/en/places`, navigate: async () => mustStay() },
    // A page the browser won't let the worker move.
    { url: "x", navigate: async () => Promise.reject(new Error("no")) },
  ];
  const registration = {
    installing: null as object | null,
    waiting: null as object | null,
  };
  const self = {
    registration,
    location: new URL(ORIGIN),
    addEventListener: (name: string, fn: (event: unknown) => void) =>
      handlers.set(name, fn),
    skipWaiting: async () => void (state.skipped = true),
    clients: {
      claim: async () => void (state.claimed = true),
      matchAll: async () => windows,
    },
  };
  const caches = {
    keys: async () => [...stores.keys()],
    open: async (name: string) => {
      const store = stores.get(name) ?? new FakeCache(net);
      stores.set(name, store);
      return store;
    },
    delete: async (name: string) => stores.delete(name),
    match: async (input: string | Request) => {
      for (const store of stores.values()) {
        const hit = await store.match(input);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  runInNewContext(readFileSync(join(dist, "sw.js"), "utf8"), {
    self,
    caches,
    fetch: (input: string | Request, init?: RequestInit) =>
      net.fetch(input, init),
    Request,
    Headers,
    Response,
    URL,
    setTimeout: (...args: Parameters<typeof setTimeout>) =>
      globalThis.setTimeout(...args),
    clearTimeout: (id: NodeJS.Timeout) => globalThis.clearTimeout(id),
    // The worker's own clock is the test's, faked or not.
    get Date() {
      return globalThis.Date;
    },
  });
  const lifecycle = async (name: string, extra: object = {}) => {
    let work: Promise<unknown> = Promise.resolve();
    handlers.get(name)!({
      ...extra,
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    });
    await work;
  };
  const request = async (
    path: string,
    {
      mode = "cors",
      method = "GET",
      headers = {} as Record<string, string>,
    } = {},
  ) => {
    const url = new URL(path, ORIGIN).href;
    let answer: Promise<Response> | null = null;
    const after: Promise<unknown>[] = [];
    handlers.get("fetch")!({
      request: { url, mode, method, headers: new Headers(headers) },
      respondWith: (promise: Promise<Response>) => (answer = promise),
      waitUntil: (promise: Promise<unknown>) => after.push(promise),
    });
    const given = answer as Promise<Response> | null;
    if (!given) return null;
    return given.then(async (response) => {
      await Promise.all(after);
      return response;
    });
  };
  return { lifecycle, request, state, registration };
}

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), "guia-offline-"));
  write("index.html", "home");
  write("+not-found.html", "lost");
  write("[locale]/places/index.html", "template");
  for (const locale of LOCALES) {
    write(`${locale}/places/index.html`, `${locale} list`);
    write(`${locale}/places/farol.html`, `${locale} farol`);
  }
  write("_expo/static/js/web/entry-1.js", "app");
  write("_expo/static/js/web/map-2.js", 'const c = "maplibregl-canvas";');
  write("_expo/static/css/map-3.css", ".maplibregl-map{}");
  write("photos/farol-aa.webp", "photo");
  write("fonts/brand.woff2", "font");
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

function site() {
  const net = new Net();
  buildWorker(dist);
  net.answers.set("/", () => new Response("home"));
  net.answers.set("/_expo/static/css/map-3.css", () => new Response("css"));
  net.answers.set("/_expo/static/js/web/entry-1.js", () => new Response("app"));
  net.answers.set("/fonts/brand.woff2", () => new Response("font"));
  for (const locale of LOCALES) {
    net.answers.set(`/${locale}/places`, () => new Response(`${locale} list`));
    net.answers.set(
      `/${locale}/places/farol`,
      () => new Response(`${locale} farol`),
    );
  }
  return net;
}

async function installed() {
  const net = site();
  const stores = new Map<string, FakeCache>();
  const worker = start(net, stores);
  await worker.lifecycle("install");
  await worker.lifecycle("activate");
  return { net, stores, worker };
}

describe("build-sw", () => {
  it.each([
    ["index.html", "/"],
    ["en/places/index.html", "/en/places"],
    ["en/places/farol.html", "/en/places/farol"],
    ["[locale]/places/index.html", null],
    ["+not-found.html", null],
    ["_sitemap.html", null],
    ["sw.js", null],
  ])("maps %s to %s", (file, path) => {
    expect(pagePath(file)).toBe(path);
  });

  it("leaves the map library and photos to the Save button", () => {
    const plan = buildWorker(dist);
    // The map's stylesheet is linked by every page, so it stays with them.
    expect(plan.core).toEqual([
      "/_expo/static/css/map-3.css",
      "/_expo/static/js/web/entry-1.js",
      "/fonts/brand.woff2",
    ]);
    expect(plan.map).toEqual(["/_expo/static/js/web/map-2.js"]);
    expect(plan.photos).toEqual(["/photos/farol-aa.webp"]);
    expect(plan.pages["pt-BR"]).toEqual([
      "/pt-BR/places/farol",
      "/pt-BR/places",
    ]);
  });

  it("changes version when a page changes, and only then", () => {
    const first = buildWorker(dist).version;
    expect(buildWorker(dist).version).toBe(first);
    write("en/places/farol.html", "corrected");
    expect(buildWorker(dist).version).not.toBe(first);
  });

  it("refuses an export with a missing language", () => {
    rmSync(join(dist, "nl"), { recursive: true });
    expect(() => buildWorker(dist)).toThrow(/nl/);
  });
});

describe("offline worker", () => {
  it("opens saved pages without a connection", async () => {
    const { net, worker } = await installed();
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "pt-BR" },
      ports: [],
    });
    net.online = false;
    for (const path of ["/pt-BR/places/farol", "/pt-BR/places/", "/"]) {
      const response = await worker.request(path, { mode: "navigate" });
      expect(response?.status, path).toBe(200);
    }
    const page = await worker.request("/pt-BR/places/farol", {
      mode: "navigate",
    });
    expect(await page!.text()).toBe("pt-BR farol");
    const script = await worker.request("/_expo/static/js/web/entry-1.js");
    expect(await script!.text()).toBe("app");
    const font = await worker.request("/fonts/brand.woff2");
    expect(await font!.text()).toBe("font");
  });

  it("goes to the language list for a page that is not saved", async () => {
    const { net, worker } = await installed();
    net.online = false;
    const response = await worker.request("/de/places", { mode: "navigate" });
    expect(response?.status).toBe(302);
    expect(response?.headers.get("Location")).toMatch(/\/$/);
  });

  it("shows the network's page when there is a connection", async () => {
    const { net, worker } = await installed();
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "en" },
      ports: [],
    });
    net.answers.set("/en/places/farol", () => new Response("corrected"));
    const response = await worker.request("/en/places/farol", {
      mode: "navigate",
    });
    expect(await response!.text()).toBe("corrected");
  });

  it("deletes everything the old Cotiju app stored", async () => {
    const net = site();
    const stores = new Map<string, FakeCache>();
    for (const name of [
      "supabase-rest",
      "osm-tiles",
      `workbox-precache-v2-${ORIGIN}/`,
    ]) {
      stores.set(name, new FakeCache(net));
    }
    const worker = start(net, stores);
    await worker.lifecycle("install");
    expect(worker.state.skipped).toBe(true);
    await worker.lifecycle("activate");
    expect(worker.state.claimed).toBe(true);
    expect([...stores.keys()].every((name) => name.startsWith("guia-"))).toBe(
      true,
    );
    // The old app's page is still on the screen: open the new site there.
    expect(worker.state.reloaded).toEqual([`${ORIGIN}/mare`]);
    expect(mustStay).not.toHaveBeenCalled();
  });

  it("never reloads a page of this site under a visitor's hands", async () => {
    const { worker } = await installed();
    expect(worker.state.reloaded).toEqual([]);
  });

  it("carries saved languages over to a new version, without cutting in", async () => {
    const { net, stores, worker } = await installed();
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "fr" },
      ports: [],
    });
    write("fr/places/farol.html", "fr farol 2");
    net.answers.set("/fr/places/farol", () => new Response("fr farol 2"));
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    expect(next.state.skipped).toBe(false);
    await next.lifecycle("activate");
    net.online = false;
    const page = await next.request("/fr/places/farol", { mode: "navigate" });
    expect(await page!.text()).toBe("fr farol 2");
  });

  it("keeps a language saved while a new version was waiting", async () => {
    const { net, stores, worker } = await installed();
    write("fr/places/farol.html", "fr farol 2");
    net.answers.set("/fr/places/farol", () => new Response("fr farol 2"));
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    // The older version is still in charge, so it answers this save.
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "fr" },
      ports: [],
    });
    await next.lifecycle("activate");
    net.online = false;
    const page = await next.request("/fr/places/farol", { mode: "navigate" });
    expect(page?.status).toBe(200);
  });

  it("serves this version's font while an older copy is still kept", async () => {
    const { net, stores, worker } = await installed();
    write("fr/places/farol.html", "fr farol 2");
    buildWorker(dist);
    net.answers.set("/fonts/brand.woff2", () => new Response("font 2"));
    const next = start(net, stores);
    await next.lifecycle("install");
    worker.registration.waiting = {};
    const save = { data: { type: "save-pages", locale: "fr" }, ports: [] };
    await worker.lifecycle("message", save);
    net.online = false;
    await next.lifecycle("activate");
    const font = await next.request("/fonts/brand.woff2");
    expect(await font!.text()).toBe("font 2");
  });

  it("shows the older copy of a language until the new one is there", async () => {
    const { net, stores, worker } = await installed();
    write("fr/places/farol.html", "fr farol 2");
    net.answers.set("/fr/places/farol", () => new Response("fr farol 1"));
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    const save = { data: { type: "save-pages", locale: "fr" }, ports: [] };
    await worker.lifecycle("message", save);
    const older = [...stores.keys()].filter((n) => n.startsWith("guia-pages"));
    net.online = false;
    await next.lifecycle("activate");
    const open = async () => {
      const page = await next.request("/fr/places/farol", { mode: "navigate" });
      return page!.text();
    };
    expect(await open()).toBe("fr farol 1");
    // With signal again the new copy arrives, and the older one can go.
    net.online = true;
    net.answers.set("/fr/places/farol", () => new Response("fr farol 2"));
    await next.lifecycle("message", save);
    net.online = false;
    expect(await open()).toBe("fr farol 2");
    const left = [...stores.keys()].filter((n) => n.startsWith("guia-pages"));
    expect(left).toHaveLength(1);
    expect(older).toHaveLength(1);
    expect(left).not.toEqual(older);
  });

  it("leaves the copy of a version that is waiting alone", async () => {
    const { net, stores, worker } = await installed();
    write("en/places/farol.html", "corrected");
    buildWorker(dist);
    await start(net, stores).lifecycle("install");
    const before = [...stores.keys()];
    worker.registration.waiting = {};
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "fr" },
      ports: [],
    });
    expect([...stores.keys()]).toEqual(expect.arrayContaining(before));
  });

  describe("a save that ends while a new version waits", () => {
    const NEW = "/_expo/static/js/web/map-9.js";
    const waiting = async () => {
      const { net, stores } = await installed();
      rmSync(join(dist, "_expo/static/js/web/map-2.js"));
      write(NEW.slice(1), 'const c = "maplibregl-canvas"; // 9');
      buildWorker(dist);
      const next = start(net, stores);
      await next.lifecycle("install");
      // The save began before the new version, so it holds the older code.
      const map = new FakeCache(net);
      await map.put("/_expo/static/js/web/map-2.js", new Response("old"));
      await map.put("/__saved-for-offline", new Response("{}"));
      stores.set("guia-map-v1", map);
      net.answers.set("/photos/farol-aa.webp", () => new Response("photo"));
      return { net, map, next };
    };
    const paths = (map: FakeCache) =>
      [...map.entries.keys()].map((url) => new URL(url).pathname);

    it("gets the new version's map code", async () => {
      const { net, map, next } = await waiting();
      net.answers.set(NEW, () => new Response("new"));
      await next.lifecycle("activate");
      expect(paths(map).sort()).toEqual(["/__saved-for-offline", NEW]);
    });

    it("gets it later when the signal is gone, and keeps the older until then", async () => {
      const { net, map, next } = await waiting();
      net.online = false;
      await next.lifecycle("activate");
      expect(paths(map)).toContain("/_expo/static/js/web/map-2.js");
      net.online = true;
      net.answers.set(NEW, () => new Response("new"));
      await next.lifecycle("message", {
        data: { type: "save-pages", locale: "en" },
        ports: [],
      });
      expect(paths(map).sort()).toEqual(["/__saved-for-offline", NEW]);
    });
  });

  it("keeps the code a page needs when the site changed since", async () => {
    const { net, worker } = await installed();
    net.answers.set(
      "/fr/places/farol",
      () =>
        new Response(
          '<link href="/_expo/static/css/b.css"><script src="/_expo/static/js/web/b.js"></script>',
        ),
    );
    net.answers.set("/_expo/static/js/web/b.js", () => new Response("b"));
    net.answers.set("/_expo/static/css/b.css", () => new Response("css b"));
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "fr" },
      ports: [],
    });
    net.online = false;
    for (const path of ["/_expo/static/js/web/b.js", "/_expo/static/css/b.css"])
      expect((await worker.request(path))?.status, path).toBe(200);
  });

  it("keeps the older map code while an older page still needs it", async () => {
    const { net, stores, worker } = await installed();
    const OLD = "/_expo/static/js/web/map-2.js";
    const NEW = "/_expo/static/js/web/map-9.js";
    rmSync(join(dist, OLD));
    write(NEW.slice(1), 'const c = "maplibregl-canvas"; // 9');
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    const save = { data: { type: "save-pages", locale: "fr" }, ports: [] };
    await worker.lifecycle("message", save);
    const map = new FakeCache(net);
    await map.put(OLD, new Response("old"));
    await map.put("/__saved-for-offline", new Response("{}"));
    stores.set("guia-map-v1", map);
    net.answers.set(NEW, () => new Response("new"));
    net.answers.set("/photos/farol-aa.webp", () => new Response("photo"));
    const page = net.answers.get("/fr/places/farol")!;
    net.answers.delete("/fr/places/farol");
    await next.lifecycle("activate");
    expect([...map.entries.keys()]).toContain(`${ORIGIN}${OLD}`);
    net.answers.set("/fr/places/farol", page);
    await next.lifecycle("message", save);
    expect([...map.entries.keys()]).not.toContain(`${ORIGIN}${OLD}`);
  });

  it("takes over without a signal, too", async () => {
    const { net, stores, worker } = await installed();
    write("fr/places/farol.html", "fr farol 2");
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "fr" },
      ports: [],
    });
    net.stuck = true;
    vi.useFakeTimers();
    try {
      const done = next.lifecycle("activate");
      await vi.advanceTimersByTimeAsync(4000);
      await done;
    } finally {
      vi.useRealTimers();
    }
    expect(next.state.claimed).toBe(true);
  });

  it("shows the saved page when the signal is too weak to load one", async () => {
    const { net, worker } = await installed();
    await worker.lifecycle("message", {
      data: { type: "save-pages", locale: "en" },
      ports: [],
    });
    net.stuck = true;
    vi.useFakeTimers();
    try {
      const response = worker.request("/en/places/farol", { mode: "navigate" });
      await vi.advanceTimersByTimeAsync(4000);
      expect(await (await response)!.text()).toBe("en farol");
    } finally {
      vi.useRealTimers();
    }
  });

  it("brings a saved map and photos up to a new version", async () => {
    const { net, stores } = await installed();
    const map = new FakeCache(net);
    await map.put("/__saved-for-offline", new Response("{}"));
    await map.put("/_expo/static/js/web/map-1.js", new Response("old"));
    await map.put("https://tiles.openfreemap.org/14/1/2.pbf", new Response());
    stores.set("guia-map-v1", map);
    for (const path of [
      "/_expo/static/js/web/map-2.js",
      "/photos/farol-aa.webp",
    ])
      net.answers.set(path, () => new Response("new"));
    const next = start(net, stores);
    await next.lifecycle("install");
    await next.lifecycle("activate");
    expect([...map.entries.keys()].sort()).toEqual([
      `${ORIGIN}/__saved-for-offline`,
      `${ORIGIN}/_expo/static/js/web/map-2.js`,
      "https://tiles.openfreemap.org/14/1/2.pbf",
    ]);
    net.online = false;
    for (const path of [
      "/_expo/static/js/web/map-2.js",
      "/photos/farol-aa.webp",
    ])
      expect((await next.request(path))?.status, path).toBe(200);
  });

  it("opens the saved map without a connection", async () => {
    const { net, stores, worker } = await installed();
    const map = new FakeCache(net);
    const host = "https://tiles.openfreemap.org";
    for (const path of ["/styles/liberty", "/planet", "/planet/v1/14/1/2.pbf"])
      await map.put(host + path, new Response(path));
    stores.set("guia-map-v1", map);
    net.online = false;
    for (const path of [
      "/styles/liberty",
      "/planet",
      "/planet/v1/14/1/2.pbf",
    ]) {
      const response = await worker.request(host + path);
      expect(await response!.text()).toBe(path);
    }
    await expect(
      worker.request(`${host}/planet/v1/14/9/9.pbf`),
    ).rejects.toThrow("offline");
  });

  it("saves no part of the map by itself", async () => {
    const { net, stores, worker } = await installed();
    const tile = "https://tiles.openfreemap.org/planet/v1/14/1/2.pbf";
    net.answers.set(tile, () => new Response("tile"));
    await worker.request(tile);
    expect([...(stores.get("guia-map-v1")?.entries.keys() ?? [])]).toEqual([]);
  });

  it("drops a withdrawn photo from the phone", async () => {
    const { net, stores, worker } = await installed();
    const photos = stores.get("guia-photos-v1")!;
    net.answers.set("/photos/farol-aa.webp", () => new Response("kept"));
    await worker.request("/photos/farol-aa.webp");
    await photos.put("/photos/withdrawn.webp", new Response("old"));
    await start(net, stores).lifecycle("activate");
    expect([...photos.entries.keys()]).toEqual([
      `${ORIGIN}/photos/farol-aa.webp`,
    ]);
  });
});

it("keeps a photo the visitor has seen, without a second download", async () => {
  const { net, worker } = await installed();
  net.answers.set("/photos/farol-aa.webp", () => new Response("photo"));
  await worker.request("/photos/farol-aa.webp");
  net.answers.set("/photos/gone.webp", () => new Response("", { status: 404 }));
  await worker.request("/photos/gone.webp");
  net.online = false;
  const saved = await worker.request("/photos/farol-aa.webp");
  expect(await saved!.text()).toBe("photo");
  await expect(worker.request("/photos/gone.webp")).rejects.toThrow();
});

describe("a photo changed under the same name", () => {
  const path = "/photos/farol-aa.webp";
  const seen = async () => {
    const visit = await installed();
    visit.net.answers.set(path, () => new Response("first"));
    await visit.worker.request(path);
    return visit;
  };
  const update = async ({ net, stores }: Awaited<ReturnType<typeof seen>>) => {
    write("photos/farol-aa.webp", "second");
    net.answers.set(path, () => new Response("second"));
    buildWorker(dist);
    const next = start(net, stores);
    await next.lifecycle("install");
    return next;
  };

  it("leaves a phone that saw it before the new version even takes over", async () => {
    const visit = await seen();
    await update(visit);
    const photo = await visit.worker.request(path);
    expect(await photo!.text()).toBe("second");
  });

  it("is brought up to date in a saved copy", async () => {
    const visit = await seen();
    const map = new FakeCache(visit.net);
    await map.put("/__saved-for-offline", new Response("{}"));
    visit.stores.set("guia-map-v1", map);
    visit.net.answers.set(
      "/_expo/static/js/web/map-2.js",
      () => new Response("map"),
    );
    const next = await update(visit);
    await next.lifecycle("activate");
    visit.net.online = false;
    expect(await (await next.request(path))!.text()).toBe("second");
  });

  it("never comes back with a download the older version had begun", async () => {
    const { net, stores, worker } = await installed();
    let arrive: (response: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => (arrive = resolve));
    const usual = net.fetch;
    net.fetch = async (input, init) =>
      (typeof input === "string" ? input : input.url).endsWith(path)
        ? slow
        : usual(input, init);
    const begun = worker.request(path);
    await new Promise((resolve) => setImmediate(resolve));
    write("photos/farol-aa.webp", "second");
    buildWorker(dist);
    net.fetch = usual;
    net.answers.set(path, () => new Response("second"));
    const next = start(net, stores);
    await next.lifecycle("install");
    arrive(new Response("first"));
    await begun;
    await next.lifecycle("activate");
    expect(await (await next.request(path))!.text()).toBe("second");
  });

  it("is not taken from the browser's own older download", async () => {
    const visit = await seen();
    const next = await update(visit);
    await next.lifecycle("activate");
    // The browser hands out its first download until it is told to check.
    const { net } = visit;
    const usual = net.fetch;
    net.fetch = async (input, init) => {
      const { cache } =
        typeof input === "string"
          ? (init ?? {})
          : { cache: input.cache, ...init };
      return cache === "no-cache" ? usual(input, init) : new Response("first");
    };
    await next.request(path);
    net.online = false;
    expect(await (await next.request(path))!.text()).toBe("second");
  });

  it("is not downloaded again while it stays the same", async () => {
    const visit = await seen();
    write("en/places/farol.html", "corrected");
    buildWorker(dist);
    const next = start(visit.net, visit.stores);
    await next.lifecycle("install");
    await next.lifecycle("activate");
    visit.net.online = false;
    expect(await (await next.request(path))!.text()).toBe("first");
  });
});

describe("what may be stored (legacy #65)", () => {
  const schedules = "/v1/destinations/cotijuba/boats/schedules";

  it("strips fares from previously cached schedule lists", async () => {
    const { net, worker } = await installed();
    const row = { operator: "A", fares: { rates: { weekday: 1234 } } };
    net.answers.set(schedules, () =>
      Response.json({ data: { routes: [{ schedules: [row] }] } }),
    );
    await worker.request(schedules);
    net.online = false;
    expect(await (await worker.request(schedules))!.json()).toEqual({
      data: { routes: [{ schedules: [{ operator: "A" }] }] },
    });
  });
  it("recovers a saved legacy route on a detailed request without replaying fares", async () => {
    const { net, worker } = await installed();
    const route = "/v1/destinations/cotijuba/boats/routes/r-0123456789abcdef";
    const detailed = route + "?details=1";
    net.answers.set(route, () =>
      Response.json({
        data: {
          operator: "Old",
          fares: {},
          fareCentavos: 1234,
          fareInfo: { source: "A" },
        },
      }),
    );
    await worker.request(route);
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: { operator: "Old" },
    });
    net.online = true;
    net.answers.set(route, () =>
      Response.json({ data: { operator: "New", fareCentavos: 1234 } }),
    );
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: { operator: "New", fareCentavos: 1234 },
    });
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: { operator: "New" },
    });
    expect(await (await worker.request(route))!.json()).toEqual({
      data: { operator: "Old" },
    });
  });
  it("retains the offline timetable without replaying unverified prices", async () => {
    const { net, worker } = await installed();
    const url = "/v1/destinations/cotijuba/boats/routes/r-0123456789abcdef";
    const data = {
      schedules: [{ operator: "A", fares: { rates: { weekday: 1234 } } }],
      days: [{ departures: [{ local_time: "10:00", fareCentavos: 1234 }] }],
    };
    net.answers.set(url, () => Response.json({ data }));
    expect(await (await worker.request(url))!.json()).toEqual({ data });
    net.online = false;
    expect(await (await worker.request(url))!.json()).toEqual({
      data: {
        schedules: [{ operator: "A" }],
        days: [{ departures: [{ local_time: "10:00" }] }],
      },
    });
    const savedResponse = await worker.request(url);
    expect(savedResponse?.headers.get("X-Guia-Saved-Route")).toBe("1");
    net.online = true;
    const liveResponse = await worker.request(url);
    expect(liveResponse?.headers.get("X-Guia-Saved-Route")).toBeNull();
  });

  it("keeps a public answer, asked for without credentials", async () => {
    const { net, worker } = await installed();
    net.answers.set(schedules, () => new Response("times"));
    await worker.request(schedules);
    expect(net.calls.at(-1)).toMatchObject({ credentials: "omit" });
    net.online = false;
    const saved = await worker.request(schedules);
    expect(await saved!.text()).toBe("times");
  });

  it("passes an answer on when the phone has no room to keep it", async () => {
    const { net, stores, worker } = await installed();
    const full = new FakeCache(net);
    full.put = async () => Promise.reject(new Error("QuotaExceededError"));
    stores.set("guia-data-v1", full);
    net.answers.set(schedules, () => new Response("times"));
    const answer = await worker.request(schedules);
    expect(await answer!.text()).toBe("times");
  });

  it("leaves a boat list from yesterday to the network when it can", async () => {
    const { net, worker } = await installed();
    net.answers.set(schedules, () => new Response("yesterday"));
    await worker.request(schedules);
    net.answers.set(schedules, () => new Response("today"));
    expect(await (await worker.request(schedules))!.text()).toBe("today");
  });

  it.each(["no-store", "private, max-age=60"])(
    "does not keep an answer marked %s",
    async (control) => {
      const { net, worker } = await installed();
      net.answers.set(
        schedules,
        () => new Response("times", { headers: { "Cache-Control": control } }),
      );
      await worker.request(schedules);
      net.online = false;
      await expect(worker.request(schedules)).rejects.toThrow("offline");
    },
  );

  it("never stores a forecast, and has none to show without a connection", async () => {
    const weather = "/v1/destinations/cotijuba/weather";
    const { net, stores, worker } = await installed();
    net.answers.set(weather, () => new Response("31 degrees"));
    // Left to the browser: the worker neither asks nor answers.
    expect(await worker.request(weather)).toBeNull();
    net.online = false;
    expect(await worker.request(weather)).toBeNull();
    for (const [name, cache] of stores) {
      const kept = [...cache.entries.keys()];
      expect(
        kept.filter((url) => url.endsWith("/weather")),
        name,
      ).toEqual([]);
    }
  });

  it.each([
    ["/v1/admin/destinations/cotijuba/places", {}],
    ["/v1/destinations/cotijuba/boats/next", {}],
    [schedules, { headers: { Authorization: "Bearer x" } }],
    [schedules, { method: "POST" }],
    ["https://other.example.org/x.json", {}],
  ])("never touches %s %j", async (path, init) => {
    const { worker } = await installed();
    expect(await worker.request(path, init)).toBeNull();
  });
});

describe("a detailed timetable, whose prices end with their day", () => {
  // fixtures/previous-sw.js is tools/offline/sw.js of main at 67965cdd
  // (blob 9dc062f0), byte for byte: the worker a visitor still has when
  // this app first runs, until its own tabs close. It keeps any public
  // answer and replays it offline as it was, and the app would start the
  // prices' deadline anew (apps/app/src/data/api.ts). So the API lets no
  // cache keep such an answer, and this worker keeps a copy without the
  // prices itself.
  const PREVIOUS = new URL("./fixtures/previous-sw.js", import.meta.url);
  const PRICES = /fares|fareCentavos|fareInfo/;
  // The network answers a route whatever query it was asked with.
  const routePath = (url: string) => new URL(url, ORIGIN).pathname;

  /** The previous release's worker on `stores`. data() needs no build. */
  function previous(net: Net, stores: Map<string, FakeCache>) {
    write("sw.js", readFileSync(PREVIOUS, "utf8"));
    return start(net, stores);
  }

  it("is replayed with its prices by that worker while the API sends it public", async () => {
    const { url, response } = await pricedRouteAnswer();
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "public, max-age=60");
    const text = await response.text();
    const net = site();
    net.answers.set(routePath(url), () => new Response(text, { headers }));
    const worker = previous(net, new Map());
    await worker.request(url);
    net.online = false;
    const replay = await worker.request(url);
    expect(replay!.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(JSON.stringify(await replay!.json())).toMatch(PRICES);
  });

  it("is kept by that worker no longer: the API sends it no-store", async () => {
    const { url, response } = await pricedRouteAnswer();
    const net = site();
    net.answers.set(routePath(url), () => response.clone());
    const worker = previous(net, new Map());
    // Online the page still gets the API's answer as it is.
    expect(await (await worker.request(url))!.json()).toEqual(
      await response.clone().json(),
    );
    // Offline there is nothing left to replay.
    net.online = false;
    await expect(worker.request(url)).rejects.toThrow("offline");
  });

  it("is kept by this worker whatever its Cache-Control, and opens offline without the prices", async () => {
    const detailed =
      "/v1/destinations/cotijuba/boats/routes/r-0123456789abcdef?details=1";
    const priced = {
      data: {
        operator: "A",
        fares: { rates: { weekday: 1234 } },
        days: [{ departures: [{ local_time: "10:00", fareCentavos: 1234 }] }],
      },
    };
    const { net, worker } = await installed();
    net.answers.set(routePath(detailed), () =>
      Response.json(priced, { headers: { "Cache-Control": "no-store" } }),
    );
    expect(await (await worker.request(detailed))!.json()).toEqual(priced);
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: {
        operator: "A",
        days: [{ departures: [{ local_time: "10:00" }] }],
      },
    });
  });

  it("leaves that worker no price to replay from what this one kept", async () => {
    const { url, response } = await pricedRouteAnswer();
    const net = site();
    const stores = new Map<string, FakeCache>();
    buildWorker(dist);
    const worker = start(net, stores);
    net.answers.set(routePath(url), () => response.clone());
    await worker.request(url);
    net.online = false;
    // The saved timetable still opens under this worker, details included.
    const saved = await (await worker.request(url))!.json();
    expect(saved.data.route.route_from).toBe("Priced Pier");
    expect(saved.data.schedules[0].kind).toBe("regular");
    expect(JSON.stringify(saved)).not.toMatch(PRICES);
    // After launch:back the previous release's worker reads the same cache.
    const old = previous(net, stores);
    expect(await (await old.request(url))!.json()).toEqual(saved);
  });
});

describe("a tides answer, asked for with details", () => {
  const tides = "/v1/destinations/cotijuba/tides";
  const detailed = tides + "?details=1";

  it("keeps each address as its own entry, so an old page never reads the new body", async () => {
    const { net, worker } = await installed();
    net.answers.set(new URL(tides, ORIGIN).href, () =>
      Response.json({ data: { day: 1 } }),
    );
    net.answers.set(new URL(detailed, ORIGIN).href, () =>
      Response.json({ data: { day: 1, next_day_tide: { at: "x" } } }),
    );
    await worker.request(tides);
    await worker.request(detailed);
    net.online = false;
    expect(await (await worker.request(tides))!.json()).toEqual({
      data: { day: 1 },
    });
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: { day: 1, next_day_tide: { at: "x" } },
    });
  });

  const made = (day: number, more = {}) => ({
    data: { day, ...more },
    meta: { generated_at: `2027-01-0${day}T12:00:00.000Z` },
  });

  it("opens the newest answer when an old tab read the tides last", async () => {
    const { net, worker } = await installed();
    net.answers.set(new URL(detailed, ORIGIN).href, () =>
      Response.json(made(1, { next_day_tide: { at: "x" } })),
    );
    await worker.request(detailed);
    // The next day, only a tab of the previous release is online.
    net.answers.set(new URL(tides, ORIGIN).href, () => Response.json(made(2)));
    await worker.request(tides);
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual(made(2));
  });

  it("opens the newest answer when the previous release's worker saved it", async () => {
    const { net, stores, worker } = await installed();
    const first = made(1, { next_day_tide: { at: "x" } });
    net.answers.set(new URL(detailed, ORIGIN).href, () => Response.json(first));
    await worker.request(detailed);
    // After a rollback the previous worker writes to the same cache, and
    // leaves the detailed answer it does not know about.
    const [data] = [...stores.values()].filter((store) =>
      store.entries.has(new URL(detailed, ORIGIN).href),
    );
    await data!.put(tides, Response.json(made(2)));
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual(made(2));
    // The detailed answer opens again once it is the newest.
    await data!.put(detailed, Response.json({ ...first, meta: made(3).meta }));
    expect(await (await worker.request(detailed))!.json()).toEqual({
      ...first,
      meta: made(3).meta,
    });
  });

  it("keeps the saved answer when the phone has no room for the newer one", async () => {
    const { net, stores, worker } = await installed();
    const first = { data: { day: 1, next_day_tide: { at: "x" } } };
    net.answers.set(new URL(detailed, ORIGIN).href, () => Response.json(first));
    await worker.request(detailed);
    net.answers.set(new URL(tides, ORIGIN).href, () =>
      Response.json({ data: { day: 1 } }),
    );
    for (const store of stores.values()) {
      store.put = async () => {
        throw new DOMException("no room", "QuotaExceededError");
      };
    }
    await worker.request(tides);
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual(first);
  });

  describe("on a slow connection", () => {
    /** Yesterday's tides or today's, by the end of the day they are for. */
    const until = (day: string) => ({
      data: { day },
      meta: {
        generated_at: "2027-01-01T12:00:00.000Z",
        valid_until: `${day}T03:00:00.000Z`,
      },
    });
    const url = new URL(detailed, ORIGIN).href;

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date("2027-01-02T10:00:00.000Z") });
    });
    afterEach(() => vi.useRealTimers());

    async function withSaved(answer: object) {
      const { net, worker } = await installed();
      net.answers.set(url, () => Response.json(answer));
      await worker.request(detailed);
      return { net, worker };
    }

    it("waits for today's tides when the saved ones have expired", async () => {
      const { net, worker } = await withSaved(until("2027-01-02"));
      const online = net.fetch;
      net.fetch = async (input, init) => {
        await new Promise((resolve) => setTimeout(resolve, 4500));
        return online(input, init);
      };
      net.answers.set(url, () => Response.json(until("2027-01-03")));
      const response = worker.request(detailed);
      await vi.advanceTimersByTimeAsync(4500);
      expect(await (await response)!.json()).toEqual(until("2027-01-03"));
    });

    it("opens the expired ones when the connection fails after all", async () => {
      const { net, worker } = await withSaved(until("2027-01-02"));
      net.fetch = async () => {
        await new Promise((resolve) => setTimeout(resolve, 4500));
        throw new TypeError("offline");
      };
      let answered = false;
      const response = worker.request(detailed);
      void response.then(() => (answered = true));
      await vi.advanceTimersByTimeAsync(4400);
      expect(answered).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      expect(await (await response)!.json()).toEqual(until("2027-01-02"));
    });

    it("waits also when the saved ones expire during the wait", async () => {
      const { net, worker } = await withSaved(until("2027-01-03"));
      vi.setSystemTime(new Date("2027-01-03T02:59:57.000Z"));
      const online = net.fetch;
      net.fetch = async (input, init) => {
        await new Promise((resolve) => setTimeout(resolve, 4500));
        return online(input, init);
      };
      net.answers.set(url, () => Response.json(until("2027-01-04")));
      const response = worker.request(detailed);
      await vi.advanceTimersByTimeAsync(4500);
      expect(await (await response)!.json()).toEqual(until("2027-01-04"));
    });

    it("gives up the wait for an answer that never comes", async () => {
      const { net, worker } = await withSaved(until("2027-01-02"));
      net.stuck = true;
      let answered = false;
      const response = worker.request(detailed);
      void response.then(() => (answered = true));
      // Later than the page's own reads, which end after 5 and 10 seconds.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(answered).toBe(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(answered).toBe(true);
      expect(await (await response)!.json()).toEqual(until("2027-01-02"));
    });

    it("opens the expired ones when the server is down", async () => {
      const { net, worker } = await withSaved(until("2027-01-02"));
      net.answers.set(url, () => new Response("down", { status: 503 }));
      const response = await worker.request(detailed);
      expect(await response!.json()).toEqual(until("2027-01-02"));
    });

    it("still opens saved tides that are valid after four seconds", async () => {
      const { net, worker } = await withSaved(until("2027-01-03"));
      net.stuck = true;
      const response = worker.request(detailed);
      await vi.advanceTimersByTimeAsync(4000);
      expect(await (await response)!.json()).toEqual(until("2027-01-03"));
    });
  });

  it("opens the answer the previous release saved when the detailed one is not saved", async () => {
    const { net, worker } = await installed();
    net.answers.set(new URL(tides, ORIGIN).href, () =>
      Response.json({ data: { day: 1 } }),
    );
    await worker.request(tides);
    net.online = false;
    expect(await (await worker.request(detailed))!.json()).toEqual({
      data: { day: 1 },
    });
  });
});
