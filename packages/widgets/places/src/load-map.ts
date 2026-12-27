import type { ComponentType } from "react";

import type { MapViewProps } from "@guia-la/map";

/**
 * The map library is about 300 kB compressed. It loads when the map opens, so
 * the rest of the guide stays quick on a slow connection. A failed load isn't
 * remembered: calling this again asks again.
 */
export async function loadMap(): Promise<ComponentType<MapViewProps>> {
  return (await import("@guia-la/map/src/map")).MapView;
}
