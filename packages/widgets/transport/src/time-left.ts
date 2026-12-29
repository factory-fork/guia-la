import { k, type Translate } from "./format";

/**
 * The departures that haven't left at `now`, an instant in milliseconds. All
 * of them while the time is unknown: the API lists only boats still to come.
 */
export function stillToCome<T extends { departs_at: string }>(
  departures: readonly T[],
  now: number | null,
): T[] {
  return departures.filter(
    (d) => now === null || Date.parse(d.departs_at) >= now,
  );
}

/**
 * How long until a boat leaves, rounded down to the minute so it is never
 * later than the boat. Two instants and no day: which day a boat belongs to
 * stays the server's word (legacy #64). Empty while the time is unknown.
 */
export function timeLeft(
  departsAt: string,
  now: number | null,
  t: Translate,
): string {
  if (now === null) return "";
  const left = Math.max(0, Math.floor((Date.parse(departsAt) - now) / 60_000));
  const hours = Math.floor(left / 60);
  const minutes = left % 60;
  if (hours > 0) return t(k("left.hours"), { hours, minutes });
  return minutes > 0 ? t(k("left.minutes"), { minutes }) : t(k("left.now"));
}
