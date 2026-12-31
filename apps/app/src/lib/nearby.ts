import type { Place } from "@guia-la/core";

type Point = Place["location"];

const RADIANS = Math.PI / 180;

/**
 * How far apart two points are on the globe: the haversine of the angle
 * between them. It only grows with the distance, which is enough to say which
 * place is nearer, also for a visitor on the other side of the world.
 */
function apart(a: Point, b: Point): number {
  const north = Math.sin(((a.lat - b.lat) * RADIANS) / 2);
  const east = Math.sin(((a.lng - b.lng) * RADIANS) / 2);
  return (
    north * north +
    Math.cos(a.lat * RADIANS) * Math.cos(b.lat * RADIANS) * east * east
  );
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

/**
 * Every item, the nearest to `position` first. `at` says where an item is,
 * for lists that wrap a place instead of being one. The given list is left
 * as it was; without a position the caller keeps its own order.
 */
export function nearestFirst<T extends Pick<Place, "location">>(
  position: Point,
  items: readonly T[],
): T[];
export function nearestFirst<T>(
  position: Point,
  items: readonly T[],
  at: (item: T) => Point,
): T[];
export function nearestFirst<T>(
  position: Point,
  items: readonly T[],
  at: (item: T) => Point = (item) => (item as Pick<Place, "location">).location,
): T[] {
  return [...items].sort(
    (a, b) => apart(at(a), position) - apart(at(b), position),
  );
}
