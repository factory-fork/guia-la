// The next-departure band (08-3b, redrawn for issue #226). It renders GET
// /boats/next as the server computed it: which boats, which local day
// ("today", "tomorrow") and whether the timetable is available. It never
// derives a day itself; the time left is the distance between two instants.
import type {
  BoatData,
  BoatProvenanceData,
  DepartureProvenancePayload,
} from "@guia-la/contracts";
import { Band, BandTime, Heading, Text, useTheme, View } from "@guia-la/ui";

import {
  dayLabel,
  tripNotes,
  formatCheckedAt,
  formatLocalDate,
  k,
  type Translate,
} from "./format";
import { stillToCome, timeLeft } from "./time-left";

export interface NextDepartureCardProps {
  /** The /boats/next payload, with or without ?provenance=1. */
  data: BoatData | BoatProvenanceData;
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
  /** The API's time, in milliseconds, kept current by the host; null while unknown. */
  now: number | null;
  /** The place the visitor is in: the boats that leave it come first. */
  from?: string;
}

type Departure = (BoatData | BoatProvenanceData)["departures"][number];

const sourced = (d: Departure): d is DepartureProvenancePayload =>
  "source" in d;

export function NextDepartureCard({
  data,
  t,
  locale,
  now,
  from,
}: NextDepartureCardProps) {
  const { tokens } = useTheme();
  const on = { color: tokens.colors.onBar };
  const says = (title: string, text: string) => (
    <Band testID="next-departure">
      <Heading level={2} style={on}>
        {title}
      </Heading>
      <Text style={on}>{text}</Text>
    </Band>
  );
  const heading = t(k("next.heading"));
  if (!data.data_available) {
    return says(
      heading,
      data.reason === "schedule_expired" && data.valid_until !== null
        ? t(k("next.expired"), {
            date: formatLocalDate(data.valid_until, locale),
          })
        : t(k("next.invalid")),
    );
  }
  if (data.departures.length === 0) {
    return data.next_service_date !== null
      ? says(
          t(k("next.noneToday")),
          t(k("next.nextService"), {
            date: formatLocalDate(data.next_service_date, locale),
          }),
        )
      : says(heading, t(k("next.noneScheduled")));
  }
  // The page may have been open while a boat left. The first boat of each
  // route: the next one, and the next one back.
  const seen = new Set<string>();
  const here = (d: Departure) =>
    from !== undefined &&
    d.route_from.toLowerCase().includes(from.toLowerCase());
  const shown = stillToCome<Departure>(data.departures, now)
    .filter((d) => {
      const route = d.route_from + "\n" + d.route_to;
      return !seen.has(route) && seen.add(route);
    })
    .sort((a, b) => Number(here(b)) - Number(here(a)));
  const [first, ...others] = shown;
  // Every boat of this answer has left: the host is asking for the next ones.
  if (first === undefined) return says(heading, t(k("loading")));
  const route = (d: Departure) =>
    t(k("route"), { from: d.route_from, to: d.route_to });
  const sources = new Set(
    [first, ...others].flatMap((d) =>
      sourced(d)
        ? [
            t(k("provenance"), {
              source: d.source,
              date: formatCheckedAt(d.checked_at, locale, data.timezone),
            }),
          ]
        : [],
    ),
  );
  return (
    <Band testID="next-departure">
      <Heading level={2} style={on}>
        {heading}
      </Heading>
      <Text style={on}>{route(first)}</Text>
      {shown.every((d) => d.day !== "today") ? (
        <Text variant="bodySmall" style={on}>
          {t(k("next.noneToday"))}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: tokens.spacing.md,
        }}
      >
        <BandTime testID="next-departure-time">{first.local_time}</BandTime>
        <Text variant="heading" style={{ color: tokens.colors.next }}>
          {first.day === "today"
            ? timeLeft(first.departs_at, now, t)
            : dayLabel(first, t, locale)}
        </Text>
      </View>
      {others.map((d) => (
        <Text key={d.departs_at + d.schedule_id} style={on}>
          {route(d) + ": "}
          <Text style={{ ...on, fontWeight: "700" }}>
            {d.day === "today"
              ? d.local_time
              : dayLabel(d, t, locale) + ", " + d.local_time}
          </Text>
        </Text>
      ))}
      <Text variant="caption" style={{ ...on, marginTop: tokens.spacing.sm }}>
        {[
          t(k("operator"), { operator: first.operator }),
          ...tripNotes(first, t, locale),
        ].join(" · ")}
      </Text>
      {[...sources].map((line) => (
        <Text key={line} variant="caption" style={on}>
          {line}
        </Text>
      ))}
    </Band>
  );
}
