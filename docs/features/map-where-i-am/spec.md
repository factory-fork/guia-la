# Spec: "Where I am" on the places map

## 1. One position, in memory, shared by the map and the list

- **Store:** `apps/app/src/lib/where-i-am.ts` holds one module-level state:
  `{ status: "idle" | "locating" | "refused" | "unavailable"; position?: { lat, lng } }`.
  It has `subscribe`, `getSnapshot`, `canAskWhereYouAre`, `askWhereYouAre` and a
  test/relaunch `resetWhereIAm`.
- **No early ask:** nothing reads or calls `navigator.geolocation` before a
  press. `canAskWhereYouAre` only checks that the property exists
  (`"geolocation" in navigator`); `navigator.permissions` is never touched.
- **One ask per press:** `askWhereYouAre` returns early while `locating`.
  Otherwise it calls `navigator.geolocation.getCurrentPosition` exactly once
  with `{ enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }`.
  `watchPosition` is never used.
- **Results:** success stores `{ lat: coords.latitude, lng: coords.longitude }`.
  A permission error (`code === 1`) sets `refused`; a timeout or any other
  failure sets `unavailable`. The last known position is kept.
- **Whose press:** `askWhereYouAre` resolves to whether that press found the
  visitor, also when the coordinates are the same as before (the browser may
  answer from its cache). A failure, or a press while waiting, resolves to
  `false`.
- **Nothing persisted:** the store writes no URL, `localStorage`,
  `sessionStorage`, IndexedDB, cookie, cache, log or request. A reload starts
  from `idle`.
- **Hook:** `apps/app/src/hooks/use-where-i-am.ts` subscribes with
  `useSyncExternalStore` and returns `{ canLocate, status, position, locate }`.
  `canLocate` is `false` in a server snapshot, so the static export and
  the first client render match; on native it stays false.

## 2. The button and its messages (places widget)

- **Where:** `packages/widgets/places/src/map.tsx`, in the branch that draws
  the street map (the list fallback of a map that cannot be drawn has no
  button).
- **Props:** an optional `whereIAm?: { canLocate; status; position?; locate }`.
  The app host passes the hook's value; a host that does not has no button.
- **Button:** `Button` from `@guia-la/ui` (44 pt minimum target) with
  `testID="where-i-am"` and a text label: `widgets.places.whereIAm`, or
  `widgets.places.whereIAmLocating` while waiting. While locating it is
  `loading`, so a second press does nothing.
- **Live region:** a polite `Text` (`testID="where-i-am-message"`) carries one
  plain message:
  - `widgets.places.whereIAmRefused` after a refusal;
  - `widgets.places.whereIAmNotFound` after a timeout or unavailable position;
  - `widgets.places.whereIAmOutside` when a position is known but lies outside
    the map's `bounds`;
  - `widgets.places.whereIAmFound` when it lies inside, so a screen reader
    hears that the press worked.
- **Mark:** when the position is inside `bounds`, the widget passes
  `visitor={position}` and `visitorLabel={t("widgets.places.youAreHere")}` to
  `MapView`. Outside `bounds` it passes no visitor, so no mark is placed and
  the map does not move.
- **Move, not just mark:** `locate` resolves to whether that press found the
  visitor. The page that was pressed counts the presses that did and passes
  the count as `move` beside `visitor`. So a position already known when the
  page opens, or found for another map page (the app keeps earlier pages
  mounted under the open one), is a mark and no move. The same coordinates
  twice are still two moves.
  - Presses answered while the map's code is still loading end in one move, to
    the latest position, once the map is there.
  - When a map that was shown goes away, the moves it received leave the count,
    so trying the street map again repeats no old move. A press answered while no map was
    shown, or still waiting for its answer, is not old: the visitor asked this
    page, so the new map moves for it.
  - A press answered while a place's page is open over the map moves the map
    all the same: the visitor asked this map for it, and finds it there on the
    way back.
- **When the map gives up:** the list that takes its place has no button, but
  it shows a refusal or a failure, because the answer to a press may come
  later. It leaves out the messages about being on the map or outside it: it has
  no mark, and keeps its own order.
- **Pressing again** clears the message until the new answer, so a screen
  reader announces the same answer twice.

## 3. The visitor mark on the map adapter

- `MapViewProps` gains `visitor?: LatLng`, `visitorLabel?: string` and
  `move?: number`. They are read beside `selectedId`, before the drawing props
  are parsed, so they never join MapView's serialized `key`.
- `packages/map/src/map.web.tsx` keeps one extra MapLibre `Marker` for the
  visitor. Its element is a round ring with a centre dot (a different shape
  from the teardrop place pins), `role="img"`, `aria-label` from
  `visitorLabel` and `data-visitor="true"`.
- Marking and moving are two effects:
  - **Mark:** follows `visitor` and `visitorLabel`; it updates the marker's
    place and name. A changed label never moves the map.
  - **Move:** runs only when `move` goes up, once per increase, and centers on
    the visitor at that moment with `map.easeTo({ center })`, or
    `map.jumpTo({ center })` when
    `matchMedia("(prefers-reduced-motion: reduce)")` matches. The same
    coordinates twice still move. With no visitor to mark (outside `bounds`)
    it moves nothing. The map never leaves its `bounds`, so near their edge
    the mark is in view but not in the middle.
- A visitor already known when the map is built is marked, never moved to. A
  map built again (its `key` changes) keeps its mark and does not repeat an
  old move. The map instance is not rebuilt by a move.

## 4. Nearest first in the places list

- `apps/app/src/lib/nearby.ts` gains `nearestFirst(position, places)`, built on
  the same `apart` maths as `nearby`; there is no second formula.
- `apps/app/src/app/[locale]/places/index.tsx` orders its shown places with it
  only when a position is known, and adds `places.nearestFirst` to the count's own polite
  region. Without a position the order is exactly as today.

## 5. Privacy page

- `privacy.sections.notDone.body`: the promise "never asks where you are" is
  replaced, in all six locales, by: the site asks only when the button on the
  map is pressed; the position stays on the phone; we never receive or save it.
- `privacy.sections.map.body`: OpenFreeMap sees which part of the map is
  loaded, and moving to the visitor's position loads that part too.
- `CHANGED_ON` in `apps/app/src/app/[locale]/privacy.tsx` becomes
  2026-12-30 (the owner's approval date).

## 6. Locale catalogs

- `packages/widgets/places/locales/{en,pt-BR,es,fr,nl,de}.json`:
  `whereIAm`, `whereIAmLocating`, `whereIAmRefused`, `whereIAmNotFound`,
  `whereIAmFound`, `whereIAmOutside`, `youAreHere`.
- `apps/app/src/i18n/locales/{en,pt-BR,es,fr,nl,de}.json`: `places.nearestFirst`
  plus the two privacy bodies.
