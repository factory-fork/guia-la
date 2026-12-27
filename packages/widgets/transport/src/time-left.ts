import { k, type Translate } from "./format";

/** The departures that haven't left at `now`, an instant in milliseconds. */
export function stillToCome<T extends { departs_at: string }>(
  departures: readonly T[],
  now: number,
): T[] {
  return departures.filter((d) => Date.parse(d.departs_at) >= now);
}

/**
 * How long until a boat leaves, rounded down to the minute so it is never
 * later than the boat. Two instants and no day: which day a boat belongs to
 * stays the server's word (legacy #64).
 */
export function timeLeft(departsAt: string, now: number, t: Translate): string {
  const left = Math.max(0, Math.floor((Date.parse(departsAt) - now) / 60_000));
  const hours = Math.floor(left / 60);
  const minutes = left % 60;
  if (hours > 0) return t(k("left.hours"), { hours, minutes });
  return minutes > 0 ? t(k("left.minutes"), { minutes }) : t(k("left.now"));
}
