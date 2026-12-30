/**
 * The six UI locales every catalog and route must cover (D-14).
 *
 * One tuple for the whole package. `domain.ts` re-exports it, and a module
 * that `domain.ts` itself imports (`place-details.ts`) takes it from here:
 * no locale list is written twice, and nothing imports in a circle.
 */
export const UI_LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"] as const;
