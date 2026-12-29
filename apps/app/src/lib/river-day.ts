import type { DeparturePayload, TidePointPayload } from "@guia-la/contracts";

/**
 * The rest of today on the river, for the home page (issue #219): the next
 * boat each way and what the strip shows. It says only what the API said. A
 * published tide table holds highs and lows alone, so nothing here fills in
 * the water's height between them.
 */

type Boat = Pick<
  DeparturePayload,
  "route_from" | "route_to" | "departs_at" | "local_time" | "day"
>;

/**
 * Does this boat leave the destination? A timetable may name the pier in
 * full, such as "Trapiche de Cotijuba".
 */
export const leaves = (boat: Pick<Boat, "route_from">, from: string) =>
  boat.route_from.toLowerCase().includes(from.toLowerCase());

/** The day in `timeZone`, such as 2026-12-27: what the API counts days from. */
export function dayIn(timeZone: string, now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

/** The next departure of each route, the ones leaving `from` first. */
export function nextByRoute<T extends Boat>(
  departures: readonly T[],
  now: number,
  from: string,
): T[] {
  const next = new Map<string, T>();
  for (const boat of upcoming(departures, now)) {
    const route = `${boat.route_from}\n${boat.route_to}`;
    if (!next.has(route)) next.set(route, boat);
  }
  return [...next.values()].sort(
    (a, b) => Number(leaves(b, from)) - Number(leaves(a, from)),
  );
}

/**
 * Has a route run out of the boats we were given? The API answers with a
 * limited list, so it may have more.
 */
export function ranOut(departures: readonly Boat[], now: number): boolean {
  const routes = (since: number) => nextByRoute(departures, since, "").length;
  return routes(now) < routes(Number.NEGATIVE_INFINITY);
}

/** Departures still to come, in order: the page may have been open a while. */
export function upcoming<T extends Boat>(
  departures: readonly T[],
  now: number,
): T[] {
  return departures
    .filter((boat) => Date.parse(boat.departs_at) >= now)
    .sort((a, b) => Date.parse(a.departs_at) - Date.parse(b.departs_at));
}

/** Time left, rounded down to the minute: never later than the boat. */
export function timeLeft(
  departsAt: string,
  now: number,
): { hours: number; minutes: number } {
  const minutes = Math.max(0, Math.floor((Date.parse(departsAt) - now) / 6e4));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/** The hour of the day in `timeZone`, such as 14.5 for 14:30. */
export function hourIn(timeZone: string, now: number): number {
  const [hour = 0, minute = 0] = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return hour + minute / 60;
}

const hourOf = (time: string) => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return hour + minute / 60;
};

/** The strip shows this many hours, and no other day's. */
const STRIP_HOURS = 10;

export interface RiverStrip {
  /** Hours of the day at the strip's two ends. */
  start: number;
  end: number;
  /** Where now is, from 0 to 1. */
  now: number;
  boats: { time: string; at: number; label: boolean }[];
  tides: { time: string; at: number; turn: "high" | "low" }[];
}

/**
 * What the strip draws, or null when nothing is left today. `labelGap` is the
 * room a time needs, as a part of the strip: a boat too close to the last
 * named one is drawn without its time, which the Boats page has.
 */
export function riverStrip({
  now,
  timeZone,
  from,
  departures,
  points,
  labelGap = 0.13,
}: {
  now: number;
  timeZone: string;
  from: string;
  departures: readonly Boat[];
  points: readonly TidePointPayload[];
  labelGap?: number;
}): RiverStrip | null {
  const hour = hourIn(timeZone, now);
  const start = Math.min(Math.max(0, hour - 0.5), 24 - STRIP_HOURS);
  const end = start + STRIP_HOURS;
  const place = (time: string) => (hourOf(time) - start) / STRIP_HOURS;
  const shown = (at: number) => at >= 0 && at <= 1;

  let named = Number.NEGATIVE_INFINITY;
  const boats = upcoming(departures, now)
    .filter((boat) => boat.day === "today" && leaves(boat, from))
    .map((boat) => ({ time: boat.local_time, at: place(boat.local_time) }))
    .filter(({ at }) => shown(at))
    .map((boat) => {
      const label = boat.at - named >= labelGap;
      if (label) named = boat.at;
      return { ...boat, label };
    });
  const tides = points.flatMap(({ at, local_time: time, turn }) =>
    turn && Date.parse(at) >= now && shown(place(time))
      ? [{ time, at: place(time), turn }]
      : [],
  );
  if (boats.length === 0 && tides.length === 0) return null;
  return { start, end, now: (hour - start) / STRIP_HOURS, boats, tides };
}
