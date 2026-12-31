# Plan: desktop layout, part 1 (issue #286)

- **Files that change:**
  - `packages/ui/src/layout/` (new), `packages/ui/src/index.ts`,
    `packages/ui/package.json` (a `./layout` export)
  - `apps/app/src/app/+html.tsx`, `hooks/use-wide-screen.ts`
  - `apps/app/src/app/[locale]/index.tsx`, `places/[slug].tsx`,
    `components/site-header.tsx`
- **Order of work:** failing tests, then the module; failing e2e spec, then
  the pages.
- **Tests that prove it:** `packages/ui/src/layout/layout.test.tsx`,
  `apps/app/src/components/layout-shell.test.tsx`,
  `apps/app/e2e/desktop-layout.spec.ts`.
- **Risks and the riskiest step:**
  - react-native-web writes plain style objects inline, so a width that a
    query changes needs `!important`.
  - The home title and the back button now come before their pictures in the
    page, so that Tab reaches them first. They look the same.
  - The header's links still appear only once JavaScript runs, as before.
- **Rejected options:** `useWindowDimensions` for the layout (the page would
  jump after it loads); a separate stylesheet file (one more request, and one
  more file for the offline copy).

## Part 3: the places list and its map

- **Files that change:** `packages/ui/src/layout/`, `places/index.tsx`,
  `privacy.tsx`, `components/place-card.tsx`, `places-top.tsx`,
  `still-map.tsx`. The hooks of the featured card do not change.
- **Tests that prove it:** `apps/app/e2e/desktop-places.spec.ts`.
- **Risks:**
  - Every card holds its summary, hidden on a phone's compact cards.
  - The list stops featuring by the measured width of the page, not the
    window's, so the exported page starts as a phone's and nothing jumps.
  - The map beside the list is a CSS grid on the page's box, not `Columns`:
    the phone's list measures that box through the list's parent.
  - Its dots are links only from 1024 px, once the page runs.
