# Spec: Blank translation fallback

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. When a requested locale's `name` or `summary` is blank according to `isBlank` from `@guia-la/core` (e.g., `"  "` or invisible/ignorable characters), `localize` falls back to `defaultLocale` and returns `{ value, locale: defaultLocale, fallback: true, machineTranslated }` using the default entry's marker.
  2. When the default locale's text is also blank (or the requested locale equals `defaultLocale` and is blank), `localize` returns `null`.
  3. Non-blank text with leading or trailing whitespace (e.g., `"  Beach  "`) is returned unchanged, without trimming (`{ value: "  Beach  ", locale, fallback: false, machineTranslated }`).
- **Design:**
  - Import `isBlank` from `@guia-la/core` in `apps/api/src/locale.ts`.
  - In `fieldOf`, replace `if (typeof text !== "string" || text.length === 0) return null;` with `if (typeof text !== "string" || isBlank(text)) return null;`.
  - Leave `value: text` untouched so non-blank strings retain surrounding spaces verbatim.
- **i18n:** Applies uniformly to all supported locales (`en`, `pt-BR`, `es`, `fr`, `nl`, `de`) per D-14. No user-facing catalog keys are added or changed.
- **Flags:** None. Aligns `localize` with the existing `isBlank` rule in `@guia-la/core` and D-14 fallback semantics.
