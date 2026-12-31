import type { Locale } from "@guia-la/core";

import type { IconName } from "@/components/icon";
import { isLocale } from "@/i18n";

/** A link of the bottom bar. `widget` names what the destination must have. */
export interface BarItem {
  id: IconName;
  labelKey: string;
  path: string;
  widget?: string;
}

export const BAR_ITEMS: readonly BarItem[] = [
  { id: "today", labelKey: "nav.today", path: "" },
  { id: "places", labelKey: "nav.places", path: "/places" },
  {
    id: "boats",
    labelKey: "nav.boats",
    path: "/widgets/transport",
    widget: "transport",
  },
  {
    id: "mototaxi",
    labelKey: "nav.mototaxi",
    path: "/widgets/local-services",
    widget: "local-services",
  },
];

/** The language of the page at `pathname`; null where none is chosen yet. */
export function barLocale(pathname: string): Locale | null {
  const first = pathname.split("/")[1] ?? "";
  return isLocale(first) ? first : null;
}

/** The link that the page belongs to. The tides and the weather open from home. */
export function activeItem(pathname: string): IconName | null {
  const path = `/${pathname.split("/").slice(2).join("/")}`.replace(/\/$/, "");
  if (["", "/widgets/tides", "/weather"].includes(path)) return "today";
  if (path === "/widgets/places" || /^\/places(\/|$)/.test(path)) {
    return "places";
  }
  return BAR_ITEMS.find((item) => item.path === path)?.id ?? null;
}
