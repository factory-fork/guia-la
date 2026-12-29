# Spec: Validate widget card routes against declared routes

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. For every entry `card` at index `i` in `manifest.cards`, `card.route` must
     exactly match some `route.pattern` in `manifest.routes`.
  2. When a card route does not match any declared route pattern,
     `WidgetManifest.parse` / `WidgetManifest.safeParse` and `defineWidget`
     fail with a `ZodError` containing a `custom` issue at path
     `["cards", i, "route"]` whose message includes the offending route string.
  3. Multiple invalid cards are all reported with their respective array
     indices and route values.
  4. A manifest whose card routes match one of its own `routes[].pattern`
     entries remains valid, and a manifest with `cards: []` remains valid.
  5. `WidgetManifest.pick(...)` continues to work at runtime and compile time
     for empty masks (`WidgetManifest.pick({})`) and field subsets
     (`WidgetManifest.pick({ id: true })`).
  6. `WidgetManifest.shape.id.options` continues to expose the widget ID list.
  7. Structural errors (such as missing/non-array `routes` or non-string
     `cards[0].route`) continue to report their own field issues without
     throwing inside the cross-field check.
- **Design:** Define the unrefined object schema as `WidgetManifestObject`,
  attach the card-route check via `.superRefine(...)` to produce the exported
  `WidgetManifest`, and build a `Set<string>` of `routes[].pattern` values
  inside the refinement for O(1) lookup without prototype collisions. Because
  Zod v4 (`zod@4.6.7`) throws `".pick() cannot be used on object schemas
  containing refinements"` when `.pick()` is called on an object schema with
  checks, bind `WidgetManifest.pick` to
  `WidgetManifestObject.pick.bind(WidgetManifestObject)` so existing callers
  keep working. Picked subsets do not carry the cross-field card-route check.
  The inferred `WidgetManifest` type and `defineWidget` signature are
  unchanged.
- **i18n:** No user-facing strings added or changed. Validation error messages
  are developer-facing English strings matching `validateNativeDeps` and Zod's
  built-in errors. All six required locales (`en`, `pt-BR`, `es`, `fr`, `nl`,
  `de`) are unchanged (D-14).
- **Flags:** No contradictions with `SPEC.md` or recorded decisions.
