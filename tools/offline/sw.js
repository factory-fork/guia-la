// guia.la offline worker (launch unit L-3; D-10 web half, D-30(f)).
//
// build-sw.mjs fills in BUILD and writes this file to dist/sw.js. The old
// Cotiju app registered its worker at the same address, so a phone that still
// has it installed updates to this one by itself, and activate() below then
// deletes every cache the old app left (legacy issue #65 stored signed-in
// answers in one of them).
//
// Only public content is ever stored: exported files of the site, and GET
// answers on the PUBLIC_API allowlist, which are requested without
// credentials. Everything else goes straight to the network.

const BUILD = self.__GUIA_BUILD__ ?? {
  version: "dev",
  core: [],
  pages: {},
  map: [],
  photos: [],
  photoVersions: {},
};

const CORE = `guia-core-${BUILD.version}`;
const PAGES = `guia-pages-${BUILD.version}`;
const DATA = "guia-data-v1";
// Written by the page when a visitor presses "Save for offline"; the map
// library, the island's tiles and the photos are too big to save unasked.
// A photo that was seen is kept here too.
const MAP = "guia-map-v1";
const PHOTOS = "guia-photos-v1";
const KEEP = [CORE, PAGES, DATA, MAP, PHOTOS];

const MAP_HOST = "tiles.openfreemap.org";
const SLOW_MS = 4000;
/**
 * The end of a longer wait. The page's own reads give up after 5 and 10
 * seconds: an expired answer that came before would count as a good one.
 */
const LAST_MS = 15000;

/**
 * Written last by the page's "Save for offline", so it is there only when the
 * whole save finished.
 */
const SAVED_MARK = "/__saved-for-offline";
/** On a stored photo: which picture its address showed (offline.json). */
const PHOTO_VERSION = "X-Guia-Photo";

// "Next boat" is left out on purpose: the server works it out for the moment
// it is asked, so a stored answer would name a boat that has already left.
// The weather is left out too: a forecast may be shown for 3 hours, and a
// stored one could be older. Without a connection the pages show none.
const PUBLIC_API = [
  /^\/v1\/destinations\/[a-z0-9-]+$/,
  /^\/v1\/destinations\/[a-z0-9-]+\/places(?:\/[a-z0-9-]+)?$/,
  /^\/v1\/destinations\/[a-z0-9-]+\/services(?:\/[a-z0-9-]+)?$/,
  /^\/v1\/destinations\/[a-z0-9-]+\/boats\/schedules$/,
  /^\/v1\/destinations\/[a-z0-9-]+\/boats\/routes\/[^/]+$/,
  /^\/v1\/destinations\/[a-z0-9-]+\/tides$/,
];

/** One key per page, however the host spells it: no slash at the end. */
function pageKey(pathname) {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

function localeOf(pathname) {
  const first = pathname.split("/")[1] ?? "";
  return Object.hasOwn(BUILD.pages, first) ? first : null;
}

/** A redirected answer cannot be served to a navigation, so copy it. */
async function plain(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function storePage(cache, pathname) {
  const response = await fetch(pathname, {
    cache: "no-cache",
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`${pathname}: HTTP ${response.status}`);
  await storeCode(await response.clone().text());
  await cache.put(pageKey(pathname), await plain(response));
}

/**
 * The code a page links. The site can change while this version is in charge;
 * a page that is newer than BUILD would otherwise be kept without its code.
 */
async function storeCode(html) {
  for (const [, path] of html.matchAll(/ (?:src|href)="(\/_expo\/[^"]+)"/g)) {
    if (await caches.match(path)) continue;
    await (await caches.open(CORE)).add(path);
  }
}

async function savePages(locale) {
  const paths = BUILD.pages[locale];
  if (!paths) return;
  const cache = await caches.open(PAGES);
  for (const path of paths) {
    if (await cache.match(pageKey(path))) continue;
    await storePage(cache, path);
  }
}

/** Save a language, and let an older copy go once nothing needs it. */
async function saveLanguage(locale) {
  await savePages(locale);
  // While a newer version waits, the other copy is its own, not an older one.
  const { installing, waiting } = self.registration;
  if (installing || waiting) return;
  // A weak signal can leave this undone; the next page tries again.
  await renewSaved().then(
    () => dropOlder(),
    () => dropOlder(false),
  );
}

/** Whether every page of a language is in this version's copy. */
async function isComplete(locale) {
  const cache = await caches.open(PAGES);
  for (const path of BUILD.pages[locale]) {
    if (!(await cache.match(pageKey(path)))) return false;
  }
  return true;
}

/** The languages an earlier version of this worker saved on this phone. */
async function savedLocales(names) {
  const found = new Set();
  for (const name of names.filter((n) => n.startsWith("guia-pages-"))) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const locale = localeOf(new URL(request.url).pathname);
      if (locale) found.add(locale);
    }
  }
  return [...found];
}

async function install() {
  const names = await caches.keys();
  const core = await caches.open(CORE);
  await core.addAll(BUILD.core);
  await storePage(core, "/");
  // A new version takes over with the same languages already saved, so an
  // update never leaves a phone without its guide.
  for (const locale of await savedLocales(names)) await savePages(locale);
  await renewSaved();
  // Nothing of ours yet: the old Cotiju app, or a first visit. Take over now.
  // Otherwise wait, because an open page still needs its own version's files.
  if (!names.some((name) => name.startsWith("guia-core-"))) {
    await self.skipWaiting();
  }
}

/** Bring a "Save for offline" copy up to this version of the site. */
async function renewSaved() {
  const map = await caches.open(MAP);
  const saved = Boolean(await map.match(SAVED_MARK));
  await renewPhotos(saved);
  if (!saved) return;
  await addMissing(map, BUILD.map);
  const photos = await caches.open(PHOTOS);
  for (const path of BUILD.photos) {
    if (await photos.match(path)) continue;
    await storePhoto(path, await fetch(path, { cache: "no-cache" }));
  }
}

/**
 * A photo that was replaced or withdrawn leaves the phone now, not when this
 * version takes over: the reason may be a person who can be recognized.
 */
async function renewPhotos(saved) {
  const cache = await caches.open(PHOTOS);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (isCurrent(path, await cache.match(request))) continue;
    if (!saved || !BUILD.photoVersions[path]) await cache.delete(request);
    else await storePhoto(path, await fetch(path, { cache: "no-cache" }));
  }
}

function isCurrent(path, response) {
  const version = BUILD.photoVersions[path];
  return Boolean(version) && response.headers.get(PHOTO_VERSION) === version;
}

/**
 * Each photo carries its own version, so a slow download of the old picture
 * can never pass for the new one.
 */
async function storePhoto(path, response) {
  if (response.status !== 200) throw new Error(`${path}: ${response.status}`);
  const headers = new Headers(response.headers);
  headers.set(PHOTO_VERSION, BUILD.photoVersions[path] ?? "");
  const stamped = new Response(await response.blob(), { headers });
  await (await caches.open(PHOTOS)).put(path, stamped);
}

async function addMissing(cache, paths) {
  for (const path of paths) {
    if (!(await cache.match(path))) await cache.add(path);
  }
}

async function activate() {
  const names = await caches.keys();
  // What was saved while this version waited is only in the older copy. Pages
  // can't open until this is over, so a weak signal ends the try, and the
  // older files stay until the new ones are here.
  const work = [renewSaved(), ...(await savedLocales(names)).map(savePages)];
  const [renewed] = await withTimeout(Promise.allSettled(work), SLOW_MS).catch(
    () => [],
  );
  await dropOlder(renewed?.status === "fulfilled");
  // A photo withdrawn from the site also leaves the phones that saved it.
  await dropOthers(PHOTOS, BUILD.photos);
  await self.clients.claim();
  // The old app is still on the screen, and its files are gone: open the new
  // site there. A page of this site is never reloaded.
  if (names.some((name) => !name.startsWith("guia-"))) {
    const pages = await self.clients.matchAll({ type: "window" });
    // Not awaited: the page's request waits for this worker to be active, and
    // it would never be while it waited for the page.
    for (const page of pages) {
      const isNew = localeOf(new URL(page.url, self.location).pathname);
      if (!isNew) page.navigate(page.url).catch(() => {});
    }
  }
}

/**
 * Delete older copies, but not one that still holds a language alone. The map
 * code of older versions goes only after all of them, and only when a saved
 * copy has the new code.
 */
async function dropOlder(renewed = true) {
  const names = await caches.keys();
  const older = names.filter((name) => !KEEP.includes(name));
  let needed = false;
  for (const locale of await savedLocales(older)) {
    if (!(await isComplete(locale))) needed = true;
  }
  for (const name of older) {
    if (needed && /^guia-(?:core|pages)-/.test(name)) continue;
    await caches.delete(name);
  }
  if (renewed && !needed) await dropOthers(MAP, [...BUILD.map, SAVED_MARK]);
}

/** The saved page of this version, else of an older one kept for it. */
async function savedPage(key) {
  const own = await (await caches.open(PAGES)).match(key);
  if (own) return own;
  if (key === "/") return (await caches.open(CORE)).match(key);
  for (const name of await caches.keys()) {
    if (!name.startsWith("guia-pages-")) continue;
    const page = await (await caches.open(name)).match(key);
    if (page) return page;
  }
  return undefined;
}

/** Delete this site's files that `paths` does not name; keep other hosts'. */
async function dropOthers(name, paths) {
  const current = new Set(paths);
  const cache = await caches.open(name);
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) continue;
    if (!current.has(url.pathname)) await cache.delete(request);
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * The network's answer, or the saved one when the signal is missing, too slow
 * or the server is down. With nothing saved it waits for the network. A saved
 * answer that is `useless` when the signal is too slow waits longer.
 */
async function freshOr(saved, network, useless = async () => false) {
  if (!saved) return network;
  const within = async (ms) => {
    const response = await withTimeout(network, ms);
    return response.status >= 500 ? saved : response;
  };
  try {
    return await within(SLOW_MS);
  } catch {
    if (!(await useless())) return saved;
    return within(LAST_MS - SLOW_MS).catch(() => saved);
  }
}

async function page(request, url) {
  const key = pageKey(url.pathname);
  const saved = await savedPage(key);
  try {
    return await freshOr(saved, fetch(request));
  } catch (error) {
    // This page is not on the phone, but the language list always is.
    if (key === "/") throw error;
    return Response.redirect(`${self.location.origin}/`, 302);
  }
}

/** Files whose name changes with their content. */
async function file(request) {
  // A font keeps its name, so this version's copy comes before an older one.
  const current = await (await caches.open(CORE)).match(request);
  return current ?? (await caches.match(request)) ?? fetch(request);
}

function mayStore(response) {
  const control = response.headers.get("Cache-Control") ?? "";
  return response.ok && !/\b(?:no-store|private)\b/i.test(control);
}

/** A JSON.parse reviver that leaves every price out. */
function noPrice(key, value) {
  return key === "fares" || key === "fareCentavos" || key === "fareInfo"
    ? undefined
    : value;
}

/**
 * The answer as a response without its prices: same status and headers. The
 * prices of a detailed answer end with their day, so the API lets no cache
 * keep it. The previous release's worker is still in charge of some pages
 * then, and it replays whatever this one left in the data cache as it is.
 */
async function withoutPrices(response) {
  return Response.json(JSON.parse(await response.text(), noPrice), {
    status: response.status,
    headers: response.headers,
  });
}

/** When the API made a saved answer; 0 when it does not say. */
async function madeAt(response) {
  try {
    const { meta } = await response.clone().json();
    return Date.parse(meta.generated_at) || 0;
  } catch {
    return 0;
  }
}

/**
 * Whether a saved answer is past its time. The worker only has the phone's
 * clock; when that is wrong, the page still finds the saved tides by the
 * API's time (readTides in apps/app/src/data/api.ts).
 */
async function hasExpired(response) {
  try {
    const { meta } = await response.clone().json();
    return Date.parse(meta.valid_until) <= Date.now();
  } catch {
    return false;
  }
}

async function data(url) {
  const cache = await caches.open(DATA);
  const boatRoute = url.pathname.includes("/boats/routes/");
  const boatTimetable = boatRoute || url.pathname.endsWith("/boats/schedules");
  // The query is part of the address: an answer asked for with details=1 is
  // its own entry, so an older page asking without it never reads the newer
  // body. Only the boats' price rules below treat it specially.
  const detailed = url.search === "?details=1";
  const detailedRoute = boatRoute && detailed;
  const tide = url.pathname.endsWith("/tides");
  const detailedTide = tide && detailed;
  const network = fetch(url.href, {
    ...(boatTimetable && { cache: "no-store" }),
    credentials: "omit",
    headers: { Accept: "application/json" },
  }).then(async (response) => {
    // A detailed timetable is kept whatever its Cache-Control, and without
    // its prices: the saved timetable still opens offline, and no worker can
    // replay a price from it.
    const kept = detailedRoute
      ? response.ok && (await withoutPrices(response.clone()).catch(() => null))
      : mayStore(response) && response.clone();
    if (kept) {
      // A phone without room still gets the answer.
      await cache.put(url.href, kept).catch(() => {});
    }
    return response;
  });
  let saved = await cache.match(url.href);
  // An upgraded app can still open a timetable saved before details=1, or a
  // tide answer saved by the previous release under the address without it.
  // Never serve an enriched entry to a strict, older client.
  // An old tab, or the previous worker after a rollback, may have saved the
  // tides last: the newest answer opens.
  if (detailedTide || (!saved && detailedRoute)) {
    const plain = await cache.match(url.origin + url.pathname);
    if (!saved || (plain && (await madeAt(plain)) > (await madeAt(saved)))) {
      saved = plain;
    }
  }
  // Yesterday's tides can't be shown, so they never end the wait for today's.
  const response = await freshOr(
    saved,
    network,
    async () => tide && (await hasExpired(saved)),
  );
  // A saved timetable is useful without a connection, but we cannot
  // establish the age of its prices. This covers an entry kept by an
  // earlier version of this worker or by the previous release.
  if (
    boatTimetable &&
    saved &&
    response === saved &&
    (boatRoute ||
      saved.headers.get("Content-Type")?.includes("application/json"))
  ) {
    return Response.json(JSON.parse(await saved.text(), noPrice), {
      headers: boatRoute ? { "X-Guia-Saved-Route": "1" } : {},
    });
  }
  return response;
}

async function map(request, url) {
  const saved = await (await caches.open(MAP)).match(url.href);
  // A tile's address names its version, so a saved one is never out of date.
  // The style and the tile list name the current version: ask first.
  if (saved && /\.(?:pbf|png|webp|jpg)$/.test(url.pathname)) return saved;
  return freshOr(saved, fetch(request));
}

/** A photo stays once it was seen: it is already downloaded and paid for. */
async function photo(event) {
  const { request } = event;
  const path = new URL(request.url).pathname;
  const saved = await (await caches.open(PHOTOS)).match(path);
  if (saved && isCurrent(path, saved)) return saved;
  try {
    // Checked with the site: the browser may still hold an older picture.
    const response = await fetch(path, { cache: "no-cache" });
    // The picture shows while it arrives. A phone without room keeps none.
    event.waitUntil(storePhoto(path, response.clone()).catch(() => {}));
    return response;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

/** The handler for a request, or null to leave it to the browser. */
function route(request) {
  if (request.method !== "GET") return null;
  if (request.headers.get("Authorization")) return null;
  const url = new URL(request.url);
  if (url.hostname === MAP_HOST) return () => map(request, url);
  if (url.origin !== self.location.origin) return null;
  if (PUBLIC_API.some((pattern) => pattern.test(url.pathname))) {
    return () => data(url);
  }
  if (url.pathname.startsWith("/v1/")) return null;
  if (request.mode === "navigate") {
    return localeOf(url.pathname) || url.pathname === "/"
      ? () => page(request, url)
      : null;
  }
  if (url.pathname.startsWith("/photos/")) return photo;
  if (
    url.pathname === "/manifest.webmanifest" ||
    /^\/(?:_expo|assets|fonts|map|icons)\//.test(url.pathname)
  ) {
    return () => file(request);
  }
  return null;
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("fetch", (event) => {
  const handler = route(event.request);
  if (handler) event.respondWith(handler(event));
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "apply-update") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (event.data?.type !== "save-pages") return;
  event.waitUntil(
    saveLanguage(event.data.locale).then(
      () => event.ports[0]?.postMessage({ ok: true }),
      () => event.ports[0]?.postMessage({ ok: false }),
    ),
  );
});
