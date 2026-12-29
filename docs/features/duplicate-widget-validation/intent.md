# Intent: Duplicate widget validation

- **Problem:** `validateDestination` in `packages/widget-sdk/src/destination.ts`
  does not check whether `destination.widgets` lists the same widget id more
  than once. When the duplicated widget defines a route, validation throws a
  misleading duplicate-route error (`has duplicate route <pattern>`). When the
  duplicated widget has no routes (`routes: []`), validation succeeds without
  reporting the duplicate widget (GitHub #188).
- **Outcome:** `validateDestination` rejects any destination whose `widgets`
  array contains a known widget id more than once, throwing an error that
  names both the source (`context.destinationFile` or `Destination <id>`) and
  the repeated widget id: `<source> lists widget <id> twice`. Two distinct
  widgets that declare the same route pattern continue to fail with
  `<source> has duplicate route <pattern>`.
- **Affected users and systems:** developers configuring destination manifests,
  `@guia-la/widget-sdk` destination validation, and `tools/compose/compose.mjs`
  which calls `validateDestination`.
- **Constraints:** keep the change minimal and scoped to
  `packages/widget-sdk/src/destination.ts`, its unit tests, feature docs, and
  evidence; no new dependencies or lockfile changes; no visitor-facing UI
  strings or locale catalog changes (D-14 remains `en/pt-BR/es/fr/nl/de`).
- **Open questions:** None.
