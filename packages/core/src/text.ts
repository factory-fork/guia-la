/**
 * Text that carries nothing: empty, or only whitespace and invisible format
 * characters (Unicode category Cf, such as zero-width space U+200B and word
 * joiner U+2060). `trim()` removes every Unicode whitespace character, but
 * not those format characters, which show nothing either. SQLite's own trim()
 * strips spaces only, so a column CHECK is the weaker backstop, never this
 * rule's replacement.
 */
export function isBlank(value: string): boolean {
  return value.replace(/[\s\p{Cf}]/gu, "") === "";
}
