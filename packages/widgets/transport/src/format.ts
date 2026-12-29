// Display helpers for the transport widget (08-3b). They format values the
// server already computed; none of them reads the device clock or decides
// which day it is (legacy #64).
import type { DeparturePayload } from "@guia-la/contracts";
import { formatBRL } from "@guia-la/ui";

/** A translate function: i18next's t, or a test stand-in. */
export type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The widget's string key for a short name. */
export const k = (name: string) => `widgets.transport.${name}`;

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * A local calendar date ("2026-12-07") as a short localized date. The date
 * is read as a UTC calendar day and formatted in UTC, so the device's zone
 * can never move it to another day.
 */
export function formatLocalDate(date: string, locale: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  let f = dateFormats.get(locale);
  if (f === undefined) {
    f = new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    dateFormats.set(locale, f);
  }
  return f.format(new Date(Date.UTC(y, m - 1, d)));
}

/** An instant (checked_at) as a date in the destination's zone. */
export function formatCheckedAt(
  iso: string,
  locale: string,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

/** Today, tomorrow or the date, from the server's own day label. */
export function dayLabel(
  departure: { day: "today" | "tomorrow" | "later"; local_date: string },
  t: Translate,
  locale: string,
): string {
  if (departure.day === "today") return t(k("day.today"));
  if (departure.day === "tomorrow") return t(k("day.tomorrow"));
  return formatLocalDate(departure.local_date, locale);
}

export function tripNotes(
  trip: Pick<
    DeparturePayload,
    "kind" | "crossingMinutes" | "fareCentavos" | "fareInfo"
  >,
  t: Translate,
  locale: string,
) {
  const notes: string[] = [];
  if (trip.kind) notes.push(t(k("fare." + trip.kind)));
  if (trip.crossingMinutes)
    notes.push(t(k("fare.minutes"), { count: trip.crossingMinutes }));
  if (trip.fareCentavos === undefined) return notes;
  notes.push(formatBRL(trip.fareCentavos, locale));
  if (trip.fareInfo) {
    const { source, checkedAt, validUntil } = trip.fareInfo;
    notes.push(
      t(k("provenance"), {
        source,
        date: formatCheckedAt(checkedAt, locale, "UTC"),
      }),
      t(k("schedules.validUntil"), {
        date: formatCheckedAt(validUntil, locale, "UTC"),
      }),
    );
  }
  return notes;
}
