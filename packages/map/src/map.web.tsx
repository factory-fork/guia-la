// Red stub: the MapLibre web adapter lands in the next commit.
import type { MapViewProps } from "./contract.js";

export type WebMapViewProps = MapViewProps & {
  onTilesUnavailable?: () => void;
};

export function MapView(_props: WebMapViewProps): null {
  return null;
}
