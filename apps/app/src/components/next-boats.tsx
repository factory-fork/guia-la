import { useTranslation } from "react-i18next";
import { View } from "react-native";

import type { DeparturePayload } from "@guia-la/contracts";
import { BandTime, Heading, Text, useTheme } from "@guia-la/ui";

import { nextByRoute, timeLeft } from "@/lib/river-day";

/** The next boat, large, and the next one the other way under it. */
export function NextBoats({
  departures,
  now,
  from,
}: {
  departures: readonly DeparturePayload[];
  /** The API's time, or null while it is unknown: then nothing is counted. */
  now: number | null;
  from: string;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { onBar, next } = tokens.colors;
  const [first, ...others] = nextByRoute(
    departures,
    // The API lists only boats still to come when it answers.
    now ?? Number.NEGATIVE_INFINITY,
    from,
  );
  if (!first) {
    return (
      <Heading level={2} size={3} style={{ color: onBar }}>
        {t("home.boatsNone")}
      </Heading>
    );
  }
  const when = (boat: DeparturePayload) => {
    if (boat.day === "tomorrow") return t("home.tomorrow");
    if (boat.day === "later") {
      return new Intl.DateTimeFormat(i18n.language, {
        weekday: "long",
        timeZone: "UTC",
      }).format(Date.parse(boat.local_date));
    }
    if (now === null) return "";
    const { hours, minutes } = timeLeft(boat.departs_at, now);
    if (hours > 0) return t("home.inHours", { hours, minutes });
    return minutes > 0 ? t("home.inMinutes", { minutes }) : t("home.leaving");
  };
  return (
    <View testID="next-boats" style={{ gap: tokens.spacing.xs }}>
      <Heading level={2} size={3} style={{ color: onBar }}>
        {t("home.nextBoat", { to: first.route_to })}
      </Heading>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: tokens.spacing.md,
        }}
      >
        <BandTime testID="next-boat-time">{first.local_time}</BandTime>
        <Text variant="heading" style={{ color: next }}>
          {when(first)}
          {first.fareCentavos === undefined
            ? null
            : " · " +
              new Intl.NumberFormat(i18n.language, {
                style: "currency",
                currency: "BRL",
              }).format(first.fareCentavos / 100)}
        </Text>
      </View>
      {others.map((boat) => (
        <Text
          key={`${boat.route_from}-${boat.route_to}`}
          variant="body"
          style={{ color: onBar }}
        >
          {t("home.otherBoat", { from: boat.route_from, to: boat.route_to })}
          {": "}
          <Text style={{ color: onBar, fontWeight: "700" }}>
            {boat.day === "today"
              ? boat.local_time
              : `${boat.local_time}, ${when(boat)}`}
          </Text>
        </Text>
      ))}
    </View>
  );
}
