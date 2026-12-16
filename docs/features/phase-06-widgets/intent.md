# Intent: Phase 06 widget contract, compiler and two destination builds

- **Problem:** White-label support must change what is compiled into a
  build. In the legacy app it changed only what the UI showed. Feature
  flags hid screens while every feature stayed in the public bundle
  (`planning/src/phases/phase-06.md:27`). Runtime hiding is not
  exclusion. A reviewer cannot tell from such a build which widgets
  ship, which routes exist, or which permissions are present.
- **Outcome:** A destination manifest decides the widget set at build
  time. The generator emits explicit imports for included widgets
  only. Automated assertions prove that excluded widgets are absent
  from destination web bundles, source maps and route output. Runtime
  flags can hide or reorder compiled widgets. They cannot add one.
  The proof uses cheap placeholder widgets, before real features
  depend on the contract
  (`planning/src/phases/phase-06.md:17,31,210`).
- **Affected users and systems:** Visitors get a smaller Cotijuba web
  build and a Serra demo build, each with only its own widgets.
  Destination operators get a build whose contents match the manifest.
  Developers and agents add a widget through one contract, one
  sentinel, one story and one manifest entry. Reviewers read the
  per-profile manifest JSON and the exclusion report. Phase 08 builds
  real widget verticals inside this container
  (`planning/src/phases/phase-06.md:249-256`).
- **Starting point in this repo:** `packages/widget-sdk/src/index.ts`
  is an empty stub. There are no placeholder widget packages, no
  `destinations/` or `profiles/` directories, no `tools/compose`
  generator and no `apps/app/src/generated/` output. `tools/README.md`
  reserves `tools/compose` for this phase. Three build variants
  already exist through `APP_VARIANT` in `apps/app/app.config.ts` and
  `apps/app/src/config/env.ts`: `flagship`, `cotijuba-web` and
  `serra-web`. In `apps/app/app.config.ts`, `flagship` maps to the
  single destination `cotijuba` today. Root scripts already export
  Cotijuba web and Serra web (`package.json`: `export:web`,
  `export:web:serra`) into the same `apps/app/dist` directory. There
  is no flagship web export script. The app already has a
  fixture-backed Places journey at
  `apps/app/src/app/[locale]/places/`, outside any widget package.
  App strings live in six catalogs under
  `apps/app/src/i18n/locales/`, checked by
  `tools/i18n-check/i18n-check.mjs`. `packages/contracts`,
  `packages/api-client` and `apps/api` from Phase 07 already exist in
  this tree. `packages/map` (`@guia-la/map`) does not exist yet.
- **Constraints:**
  - D-06 (`approved`, owner, 2026-11-21): prove JS and route exclusion
    for two web profiles with negative assertions. Compose
    permissions and config for the flagship. Per-destination native
    exclusion is a one-module spike only. A general native mechanism
    is deferred until a partner native app is approved
    (`planning/decisions.md`, D-06;
    `planning/src/phases/phase-06.md:23`).
  - D-14 (`approved`): locales `en`, `pt-BR`, `es`, `fr`, `nl`, `de`
    are all required. No hardcoded user-facing string. Compose fails
    on a widget string that lacks any locale
    (`SPEC.md` section 10a;
    `planning/src/phases/phase-06.md:71,74`).
  - D-15 (`approved`): intent, then spec, then plan. Gates land before
    or with the first feature that needs them. Each PR commits its
    failing test first and quotes the red and green runs.
  - D-08 (`approved`): free tiers only. The optional native spike
    needs human approval before any build spend
    (`planning/src/phases/phase-06.md:65,239`).
  - D-02 (client stack) and D-07 (one flagship app) are `proposed`
    in `planning/decisions.md`. This phase does not upgrade them.
  - D-24 (`approved`): merges follow `AGENTS.md`. Dependency and
    lockfile changes, weakened gates, and decision status changes
    stay on the stop list and need the owner, except the settled
    items in D-25 (`approved`, owner, 2026-12-12).
  - Approval-list items 5 (spend), 7 (weakening a check), 9
    (governance and workflow files), 11 (deploys) and 12 (failing
    tests) still apply (`docs/security/APPROVAL-LIST.md`).
- **Open questions:**
  - **Settled under D-25 (2026-12-12):** Does the placeholder `places`
    widget replace the existing journey, or sit beside it? It sits
    beside the existing `apps/app/src/app/[locale]/places/` journey,
    under the visible widget namespace at `/<locale>/widgets/places`.
    The existing journey at `/<locale>/places` stays untouched until
    Phase 08 cuts `/<locale>/places` over to the real widget.
  - **Settled under D-25 (2026-12-12):** What shape do generated
    widget routes take?
    `apps/app/src/app/[locale]/(widgets)/widgets/<id>/`, so the URL is
    `/<locale>/widgets/<id>`. The locale prefix follows D-14. The
    `(widgets)` group does not appear in URLs, but the visible
    `widgets` segment does, so a generated stub cannot collide with a
    hand-written route such as `/<locale>/places`. Stubs are keyed off
    each widget's `routes[].pattern`. A planned test asserts that
    generated route patterns never collide with hand-written routes.
    Phase 08 cuts `/<locale>/places` over.
  - **Settled under D-25 (2026-12-12):** Which file is the source of
    truth for destinations and profiles?
    `destinations/<slug>/destination.ts` decides widget selection.
    `packages/fixtures/<slug>/destination.json` keeps content.
    Compose fails when slug or locales disagree.
    `apps/app/app.config.ts` and `apps/app/src/config/env.ts` only
    read the selected profile.
  - **Settled under D-25 (2026-12-12):** How does composed config
    reach `apps/app/app.config.ts`? The generator writes plain
    JavaScript beside `app.config.ts` as `app.config.generated.js`,
    required from it. Nothing generated is inlined into the
    hand-written file.
  - **Settled under D-25 (2026-12-12):** Approve the widget package
    names, workspace glob and lockfile change? Package names are
    `@guia-la/widgets-<id>`. The `packages/widgets/*` glob goes in
    `pnpm-workspace.yaml`, with the lockfile change, and zod for
    `@guia-la/widget-sdk`. Future dependency changes of this kind are
    eligible under D-25(b), settled in each implementation PR when its
    license, maintenance and `pnpm audit` checks pass.
  - **Settled under D-25 (2026-12-12):** Who owns the capability
    mapping, and how are `nativeDeps` validated? The mapping is
    owned in `@guia-la/widget-sdk` and reviewed by seniors. V1
    capabilities are `location`, `maps` and `offlineMaps`. `camera`
    is dropped until a widget needs it. `nativeDeps` entries are
    validated against each widget's `package.json` dependencies.
  - **Settled under D-25 (2026-12-12):** Which fields does the v1
    contract require? Required fields are `id`, `version`,
    `capabilities`, `nativeDeps`, `configSchema` (zod), `routes`,
    `cards`, `stringKeys` and `stories`. `analyticsEvents` is
    optional and must stay empty until the owner decides analytics
    (approval-list item 13). `SPEC.md` section 6 is updated to match
    in 06-1. That is a governance file, so that PR needs D-24
    review.
  - **Settled under D-25 (2026-12-12):** Where do widget strings
    live? Each widget package ships
    `locales/{en,pt-BR,es,fr,nl,de}.json`, with keys under
    `widgets.<id>.`. The generator emits merged catalogs under
    `apps/app/src/generated/`, wired into `apps/app/src/i18n/index.ts`
    in 06-4b. It never writes the hand-authored catalogs in
    `apps/app/src/i18n/locales/`. Unit 06-2a extends
    `tools/i18n-check/i18n-check.mjs` to validate
    `packages/widgets/*/locales/*.json`. A missing widget key fails
    compose and `i18n:check`.
  - **Settled under D-25 (2026-12-12):** Confirm D-07 scope for this
    phase. A web-only switcher demo is in scope as 06-6b. The choice
    persists in `localStorage`. A `?d=<slug>` URL parameter wins over
    it. The native picker waits for Phase 10. D-07 itself stays
    `proposed`.
  - **Settled under D-25 (2026-12-12):** Does Phase 06 use a fixture
    flag provider, or define the endpoint now? Phase 06 uses a
    fixture provider with the same shape as the existing flag surface:
    `destinationDataSchema.flags` in `packages/contracts/src/destination.ts`
    is a record of booleans, served by `GET /v1/destinations/:slug` in
    `apps/api/src/routes/v1/destinations.ts`. No new endpoint is defined
    in Phase 06. Phases 07 and 08 reconcile the fixture provider with
    that served shape.
  - **Settled under D-25 (2026-12-12):** Add dependency-cruiser, or
    use ESLint only for v1? Dependency-cruiser is not added. Boundary
    enforcement is ESLint only for v1. Unit 06-5b is dropped unless a
    gap is found.
  - **Settled under D-25 (2026-12-12):** Run the S5 native spike in
    this phase, or record it as blocked? It is recorded as blocked.
    It stays blocked until `extra.eas.projectId` is set in
    `apps/app/app.config.ts` (`eas init` was pending on 2026-12-12) and a native build
    route is available. `EXPO_TOKEN` exists as a GitHub secret
    (created 2026-12-12), but that alone is not a build route and does
    not mean S5 is ready. No cloud spend without the owner under D-08.
    Run it later. Update 2026-12-15 (#96): the project ID is set and
    EAS builds run. S5 has not run; it still depends on 06-4a and owner
    approval of any cloud build.
