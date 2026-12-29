# Intent: Validate widget card routes against declared routes

- **Problem:** A widget manifest declares both its pages (`routes`) and its
  cards (`cards`), where each card specifies the `route` it opens.
  `WidgetManifest` in `packages/widget-sdk/src/definition.ts` does not verify
  that each `cards[].route` matches one of the manifest's `routes[].pattern`
  entries. A typo such as `/widgets/plces` when the route pattern is
  `/widgets/places` passes `WidgetManifest` validation and `defineWidget`,
  producing a card that opens a nonexistent page (GitHub #191).
- **Outcome:** Both `WidgetManifest` parsing (`parse` / `safeParse`) and
  `defineWidget` reject any card whose `route` is not equal to one of the
  manifest's own `routes[].pattern` values, reporting a `ZodError` issue on
  `["cards", index, "route"]` whose message names the invalid route.
  Manifests with matching card routes or empty `cards: []` stay valid.
  `WidgetManifest.pick(...)` and `WidgetManifest.shape` continue to work for
  all existing callers.
- **Affected users and systems:** widget authors and developers using
  `@guia-la/widget-sdk`, all six widget packages (which currently declare
  `cards: []` and call `WidgetManifest.pick({})` for `configSchema`), and
  tooling reading `WidgetManifest.shape.id.options`.
- **Constraints:** preserve `WidgetManifest.pick(...)` (used by all six widget
  manifests because widget packages do not depend on `zod` directly) and
  `WidgetManifest.shape.id.options` (used by `tools/assert-exclusion.mjs` and
  `tools/compose/compose.mjs`); keep changes scoped to `@guia-la/widget-sdk`
  with no new dependencies or lockfile edits; no user-facing UI strings are
  added (developer-facing Zod validation error messages remain in English;
  D-14 locales `en/pt-BR/es/fr/nl/de` are unchanged).
- **Open questions:** None.
