import { View } from "react-native";

import { Text, useTheme } from "@guia-la/ui";

import type { WeatherDay } from "@/lib/weather";
import { clockIn, sunPlace, type Translate } from "@/lib/weather-view";

/**
 * The sun's way over the island today (issue #228): a dotted arc from sunrise
 * to sunset with the sun where it is now. At night the arc is empty.
 */

const ARC = 96;
const SUN = 32;
const DOT = 3;
const DOTS = 37;

/** How far from the top of the arc its line is, in percent, at `place` (0 to 1). */
const arcTop = (place: number) => 100 * (2 * place - 1) ** 2;

export function WeatherSun({
  day,
  now,
  timeZone,
  locale,
  t,
}: {
  /** Today, in the forecast. */
  day: WeatherDay;
  now: number;
  timeZone: string;
  locale: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const place = sunPlace(now, day.sunrise, day.sunset);
  const clock = (at: string) => clockIn(locale, timeZone, Date.parse(at));
  /** A round mark with its middle on the arc. */
  const mark = (at: number, size: number, color: string) =>
    ({
      position: "absolute",
      left: `${at * 100}%`,
      top: `${arcTop(at)}%`,
      width: size,
      height: size,
      marginLeft: -size / 2,
      marginTop: -size / 2,
      borderRadius: size / 2,
      backgroundColor: color,
    }) as const;
  const words = { color: colors.onPrimary };
  return (
    <View
      testID="weather-sun-panel"
      style={{
        overflow: "hidden",
        borderRadius: radius.xl,
        backgroundColor: colors.highlight,
      }}
    >
      <View
        style={{
          height: ARC,
          marginTop: spacing.xl,
          marginHorizontal: spacing.xl,
        }}
      >
        {Array.from({ length: DOTS }, (_, i) => (
          <View key={i} style={mark(i / (DOTS - 1), DOT, colors.onHighlight)} />
        ))}
        {place === null ? null : (
          <View testID="weather-sun" style={mark(place, SUN, colors.next)} />
        )}
      </View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          columnGap: spacing.md,
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.lg,
          backgroundColor: colors.primary,
        }}
      >
        <Text variant="label" style={words}>
          {t("weather.sunrise", { time: clock(day.sunrise) })}
        </Text>
        <Text variant="label" style={words}>
          {t("weather.sunset", { time: clock(day.sunset) })}
        </Text>
      </View>
    </View>
  );
}
