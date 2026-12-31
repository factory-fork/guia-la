# Intent: "Where I am" on the places map

- **Problem:** Issue #225 asks that a visitor on the island can find themselves on
  the places map and see the nearest places first. Today the map has pins and
  place cards but no way to show the visitor's own position, and the places list
  keeps its dataset order however far away each place is. The privacy page also
  promises that the site "never asks where you are", which stops being true once
  the button exists.
- **Outcome:**
  1. A "Where I am" button on the web places map asks the browser for the
     visitor's position only when pressed, marks it on the map, and moves the
     map to it.
  2. The position lives in memory for the session and is shared by the map and
     the places list, so the list can put the nearest place first and say that
     it does.
  3. Refused, timed out or unavailable presses say so plainly, and the map,
     pins and list keep working.
  4. The privacy page says exactly what happens to the position, and that
     OpenFreeMap sees the part of the map loaded when the map moves there.
- **Affected users and systems:** visitors on the web (phones and computers),
  the places map widget (`packages/widgets/places`), the web map adapter
  (`packages/map`), the app's places list and map host (`apps/app`), and the six
  UI locale catalogs.
- **Constraints:** no new dependency and no lockfile change; no hardcoded
  user-facing text (D-14, six locales); the position must never reach the URL,
  storage, a cache, a log or a request; the map must not be rebuilt when the
  position changes (MapView rebuilds on its serialized drawing props); motion
  follows `prefers-reduced-motion`; native apps show no button, because that
  would need `expo-location`, a new permission and store builds; the static
  export and the first render agree (availability is decided after mount).
- **Open questions:** none.
