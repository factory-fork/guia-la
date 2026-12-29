# Spec: Duplicate widget validation

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. When `destination.widgets` lists a known widget id more than once,
     `validateDestination` throws `Error("${source} lists widget ${id} twice")`,
     where `source` is `context?.destinationFile ?? "Destination " + destination.id`.
  2. This check runs whether the widget declares routes or has `routes: []`
     (or omits `routes`), and runs before checking the widget's routes or
     capabilities.
  3. Two different widgets that share the same route pattern still throw
     `Error("${source} has duplicate route ${route.pattern}")`.
  4. Existing checks for id/locale agreement with `context.fixture`, unknown
     widget ids, and undeclared capabilities remain unchanged.
- **Design:** Track validated widget ids in a `seenWidgets = new Set<string>()`
  inside `validateDestination`. On each iteration of `destination.widgets`,
  after verifying `Object.hasOwn(widgets, id)`, check `seenWidgets.has(id)`. If
  present, throw `new Error(\`${source} lists widget ${id} twice\`)`; otherwise
  call `seenWidgets.add(id)` before iterating `widget?.routes` and
  `widget?.capabilities`.
- **i18n:** Not applicable — `validateDestination` emits developer-facing
  validation error messages consistent with existing messages in
  `packages/widget-sdk/src/destination.ts`. No visitor-facing copy or locale
  files are touched (D-14).
- **Flags:** No contradictions with `SPEC.md` or `planning/decisions.md`.
