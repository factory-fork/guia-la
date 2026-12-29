import { type TextStyle, useWindowDimensions, View } from "react-native";

import { Heading, Text, useTheme } from "@guia-la/ui";

import { hourIn } from "@/lib/river-day";
import {
  labelsChance,
  nextHours,
  rainIsLikely,
  rounded,
  type WeatherHour,
} from "@/lib/weather";
import {
  HOUR_COLUMNS,
  percentIn,
  temperatureTop,
  type Translate,
} from "@/lib/weather-view";

/**
 * The next hours (issue #228): eight columns from now. A temperature sits
 * higher or lower with its value, and under it a bar stands as tall as the
 * hour's chance of rain. Each column is one thing to a screen reader, which
 * hears the hour, the temperature and the chance, also when the chance is
 * too small to be written.
 */

/** The columns' drawing: the temperatures move in its top part, the bars stand on its bottom. */
const PLOT = 148;
/** How tall the bar of a sure rain is. */
const BAR = 56;
/** On a phone narrower than this the small texts shrink, to stay apart. */
const NARROW = 360;
/** Between a temperature and the label of the tallest bar under it. */
const CLEARANCE = 6;

export function WeatherHours({
  hour,
  hours,
  now,
  timeZone,
  locale,
  t,
}: {
  /** The hour that holds `now`. */
  hour: WeatherHour;
  hours: WeatherHour[];
  now: number;
  timeZone: string;
  locale: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const strip = [hour, ...nextHours(hours, now, HOUR_COLUMNS - 1)];
  // The coldest temperature sits this far below the warmest, and still
  // clears the label of a sure rain in its own column.
  const band =
    PLOT -
    BAR -
    spacing.xs -
    tokens.typography.caption.lineHeight -
    CLEARANCE -
    tokens.typography.label.lineHeight;
  const temperatures = strip.map(({ temp_c }) => temp_c);
  return (
    <View testID="weather-next-hours" style={{ gap: spacing.sm }}>
      <Heading level={2}>{t("weather.nextHours")}</Heading>
      <View
        style={{
          borderRadius: radius.xl,
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.xs,
          backgroundColor: colors.surface,
        }}
      >
        <View
          testID="weather-hours-grid"
          role="group"
          style={{ flexDirection: "row" }}
        >
          {strip.map((at, index) => (
            <Column
              key={at.at}
              hour={at}
              index={index}
              top={temperatureTop(temperatures, at.temp_c, band)}
              timeZone={timeZone}
              locale={locale}
              t={t}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

function Column({
  hour,
  index,
  top,
  timeZone,
  locale,
  t,
}: {
  hour: WeatherHour;
  index: number;
  /** Where the temperature sits from the top of the column's drawing. */
  top: number;
  timeZone: string;
  locale: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  // Eight of the longest texts ("16 Uhr", "100 %") fit side by side.
  const tight: TextStyle = {
    letterSpacing: -0.3,
    ...(useWindowDimensions().width < NARROW && { fontSize: 11 }),
  };
  // The hour in the forecast's own zone, never the phone's.
  const name =
    index === 0
      ? t("weather.now")
      : t("weather.hour", {
          hour: Math.floor(hourIn(timeZone, Date.parse(hour.at))),
        });
  const temperature = `${rounded(hour.temp_c)}°`;
  const chance = hour.rain_chance;
  return (
    <View
      testID={`weather-hour-${index}`}
      role="img"
      accessible
      accessibilityLabel={[
        name,
        temperature,
        t("weather.rain.chanceOf", { chance }),
      ].join(", ")}
      style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}
    >
      <View style={{ height: PLOT }}>
        <Text
          variant="label"
          style={{
            position: "absolute",
            top,
            left: 0,
            right: 0,
            textAlign: "center",
          }}
        >
          {temperature}
        </Text>
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: "center",
            gap: spacing.xs,
          }}
        >
          {labelsChance(chance) ? (
            <Text
              variant="caption"
              style={{ ...tight, color: colors.focus, fontWeight: "700" }}
            >
              {percentIn(locale, chance / 100)}
            </Text>
          ) : null}
          <View
            style={{ height: BAR, width: "60%", justifyContent: "flex-end" }}
          >
            <View
              testID={`weather-hour-bar-${index}`}
              style={{
                height: `${chance}%`,
                // A small chance still shows as a line on the base.
                minHeight: 2,
                borderTopLeftRadius: radius.sm,
                borderTopRightRadius: radius.sm,
                // The same rain color, paler when rain is not likely.
                backgroundColor: rainIsLikely(chance)
                  ? colors.focus
                  : `${colors.focus}59`,
              }}
            />
          </View>
        </View>
      </View>
      <View style={{ marginTop: spacing.xs }}>
        <Text variant="caption" style={{ ...tight, textAlign: "center" }}>
          {index === 0 ? t("weather.nowShort") : name}
        </Text>
      </View>
    </View>
  );
}
