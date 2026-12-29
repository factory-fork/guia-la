import type { Place } from "@guia-la/core";

type Point = Place["location"];

/**
 * How far apart two points are, in degrees of latitude. A guide covers one
 * small area, so a flat map is enough to say which place is nearer.
 */
function apart(a: Point, b: Point): number {
  const east = (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(a.lat - b.lat, east);
}

/** The places closest to `place`, the nearest first. */
export function nearby<T extends Pick<Place, "id" | "location">>(
  place: T,
  places: readonly T[],
  most = 2,
): T[] {
  return places
    .filter(({ id }) => id !== place.id)
    .sort(
      (a, b) =>
        apart(a.location, place.location) - apart(b.location, place.location),
    )
    .slice(0, most);
}
