import type { Locale } from "@guia-la/core";

import { isLocale } from "@/i18n";

/**
 * Rewrites `pathname` (and optional `search`) to `nextLocale`, keeping the
 * rest of the path and query string intact.
 *
 * - Unknown `nextLocale` falls back safely to `"/"`.
 * - Pathnames without a known leading locale segment fall back to
 *   `/${nextLocale}` without carrying over an unrelated route's query string.
 * - Duplicate and trailing slashes in the suffix are collapsed so no
 *   protocol-relative (`//...`) path can be returned.
 */
export function switchLocalePath(
  pathname: string,
  search: string,
  nextLocale: Locale,
): string {
  if (!isLocale(nextLocale)) return "/";

  const [withoutHash = ""] = pathname.split("#");
  const [rawPath = "", inlineQuery = ""] = withoutHash.split("?");
  const parts = rawPath.split("/");
  const leading = parts[1] ?? "";

  if (!isLocale(leading)) {
    return `/${nextLocale}`;
  }

  const rest = parts.slice(2).filter(Boolean).join("/");
  const base = rest ? `/${nextLocale}/${rest}` : `/${nextLocale}`;

  const rawSearch = search || inlineQuery;
  if (!rawSearch || rawSearch === "?") return base;
  const normalizedSearch = rawSearch.startsWith("?")
    ? rawSearch
    : `?${rawSearch}`;
  return `${base}${normalizedSearch}`;
}

/**
 * Serializes Expo Router search params into a query string (`?a=1&b=2` or `""`),
 * omitting dynamic route params already represented in `pathname` (`locale`,
 * matching `slug` segments), internal `__*` keys, and empty/undefined entries.
 */
export function serializeQueryParams(
  pathname: string,
  params: Record<string, string | string[] | undefined>,
): string {
  const pathSegments = (pathname.split("#")[0] ?? "")
    .split("?")[0]
    ?.split("/")
    .slice(2)
    .filter(Boolean);
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (key === "locale" || key.startsWith("__") || value === undefined) {
      continue;
    }
    if (
      key === "slug" &&
      typeof value === "string" &&
      pathSegments?.includes(value)
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== "") query.append(key, item);
      }
      continue;
    }
    if (value !== "") {
      query.append(key, value);
    }
  }

  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}
