# Intent: local favorites without an account

- **Problem:** visitors want to remember places they plan to visit (beaches,
  restaurants, stays, trails) and find them again quickly on the list and map,
  even without a phone signal, without creating an account.
- **Outcome:** a favorite toggle on every place card and place detail page
  saves the place on the phone only (never transmitted to any server). A
  Favorites filter chip on the places list and map (`?saved=1`) shows only
  saved places, survives switching between list and map, and ignores places
  that later leave the site without an error. The privacy page states clearly
  that favorites stay only on the visitor's phone.
- **Affected users and systems:** visitors on web and phone; the places list,
  place detail page, places map host, icon set, six locale catalogs, and the
  privacy page.
- **Constraints:** no account (D-13b); no new npm dependencies or lockfile
  changes (D-24 stop list); offline-capable and SSR-safe (initial static HTML
  keeps every place link); theme tokens only; WCAG AA contrast and non-nested
  interactive elements; all user-facing strings in all 6 locales (D-14);
  privacy text change requires owner approval (`privacy.tsx`).
- **Open questions:** owner approval of the updated `privacy.sections.phone.body`
  wording across all 6 locales (and new `CHANGED_ON` date).
