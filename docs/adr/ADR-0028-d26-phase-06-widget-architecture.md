# ADR-0028. Phase 06 widget architecture

- **Decision register:** D-26
- **Status:** proposed
- **Date:** 2026-12-12
- **Deciders:** two senior reviewers under D-25 (PR #92)
- **Phase gate:** 06
- **Reversal cost:** low before Phase 06 implementation; medium after route and catalog shapes ship
- **Related:** [decision register, D-26](../../planning/decisions.md); [ADR-0027](ADR-0027-d25-senior-decisions.md) (D-25); [Phase 06 intent](../features/phase-06-widgets/intent.md); [Phase 06 spec](../features/phase-06-widgets/spec.md); [Phase 06 plan](../features/phase-06-widgets/plan.md)

## Context

Two seniors reviewed the 12 settled Phase 06 answers in PR #92 and found blockers. A `(widgets)` route group does not appear in URLs, so a placeholder `places` stub would have collided with the hand-written `/<locale>/places` route. The i18n checker read only the hand-authored app catalogs, so widget strings had no checked home. The flag surface already existed in `packages/contracts`, and the S5 native spike had no Expo project id yet.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep the first settled answers unchanged | No doc churn | Route collision, unchecked widget strings, wrong flag and S5 claims | Repo checks in PR #92 review |
| Apply the senior corrections under D-25 | Routes, strings, flags and S5 match the code that exists today | Phase 08 must cut `/<locale>/places` over explicitly | Settled by senior agreement under D-25 (PR #92) |

## Decision

settled by senior agreement under D-25 (PR #92). The 12 answers, as corrected, are:

- Generated widget routes live under `apps/app/src/app/[locale]/(widgets)/widgets/<id>/` (URL `/<locale>/widgets/<id>`), keyed off each widget's `routes[].pattern`. The placeholder `places` widget sits beside the existing `/<locale>/places` journey until Phase 08 cuts `/<locale>/places` over. A planned test asserts generated patterns never collide with hand-written routes.
- `destinations/<slug>/destination.ts` decides widget selection and `packages/fixtures/<slug>/destination.json` keeps content, with compose failing on slug or locale disagreement. Composed config is plain JavaScript in `app.config.generated.js` beside `app.config.ts`, required from it.
- Package names are `@guia-la/widgets-<id>` under the `packages/widgets/*` glob. Future dependency changes (zod, workspace glob, lockfile) are eligible under D-25(b), settled in each implementation PR when its license, maintenance and `pnpm audit` checks pass.
- The capability mapping is owned in `@guia-la/widget-sdk`. V1 capabilities are `location`, `maps` and `offlineMaps`; `camera` is dropped until a widget needs it. `nativeDeps` entries are validated against each widget's `package.json` dependencies.
- The v1 contract requires `id`, `version`, `capabilities`, `nativeDeps`, `configSchema` (zod), `routes`, `cards`, `stringKeys` and `stories`. `analyticsEvents` is optional and must stay empty until the owner decides analytics (approval-list item 13).
- Each widget ships `locales/{en,pt-BR,es,fr,nl,de}.json` with keys namespaced by widget id. The generator emits merged catalogs under `apps/app/src/generated/`, wired into `apps/app/src/i18n/index.ts` in 06-4b, never writing the hand-authored catalogs. Unit 06-2a extends `tools/i18n-check/i18n-check.mjs` to validate `packages/widgets/*/locales/*.json`, red test first.
- A web-only flagship switcher demo is in scope as 06-6b. The choice persists in `localStorage` and a `?d=<slug>` URL parameter wins over it. The native picker waits for Phase 10. D-07 stays `proposed`.
- Phase 06 uses a fixture flag provider with the same shape as `destinationDataSchema.flags` in `packages/contracts/src/destination.ts` (a record of booleans), served by `GET /v1/destinations/:slug` in `apps/api/src/routes/v1/destinations.ts`. No new endpoint is defined in Phase 06. Phases 07 and 08 reconcile.
- Boundary enforcement is ESLint only for v1, including the existing `no-restricted-syntax` rules in `eslint.config.js` for dynamic imports. Dependency-cruiser is not added. Unit 06-5b is dropped unless a gap is found.
- S5 stays blocked until `extra.eas.projectId` is set in `apps/app/app.config.ts` (`eas init` was pending on 2026-12-12) and a native build route is available. `EXPO_TOKEN` exists as a GitHub secret (created 2026-12-12), but that alone is not a build route. No cloud spend without the owner under D-08. Update 2026-12-15: `extra.eas.projectId` is set in `apps/app/app.config.ts` and EAS builds run, both since 2026-12-15 (#96). S5 has not run; it still depends on 06-4a and owner approval of any cloud build.

## Evidence

Senior reviews on PR #92 under D-25 found the route collision, the widget-string gap, the existing flag surface, and the missing Expo project id, each verified against the repo at head `3aaea68`.

## Consequences

Phase 06 builds generated routes under `/<locale>/widgets/<id>`, ships widget strings through generated catalogs checked by `i18n:check`, and reuses the existing flag shape. Phase 08 cuts `/<locale>/places` over, and Phases 07 and 08 reconcile the fixture flag provider. S5 remains blocked and claims no readiness.
