import { View } from "react-native";

import { Heading, Text, useTheme } from "@guia-la/ui";

import { Picture } from "@/components/picture";
import { WEATHER_DRAWINGS } from "@/data/destination-art";
import {
  conditionOf,
  pictureOf,
  rounded,
  type WeatherDay,
} from "@/lib/weather";
import {
  percentIn,
  sharedRanges,
  weekdayIn,
  type Translate,
} from "@/lib/weather-view";

/** The bar of a day that is as warm all day still shows as a mark. */
const MARK = 8;

/**
 * The next days (issue #228), from tomorrow: the bars share one scale, so the
 * columns before them are equally wide in every row. A screen reader hears a
 * row as one sentence, with the words the numbers need.
 */
export function WeatherDays({
  days,
  locale,
  t,
}: {
  days: WeatherDay[];
  locale: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  if (days.length === 0) return null;
  const ranges = sharedRanges(days);
  return (
    <View testID="weather-days">
      <Heading level={2}>{t("weather.nextDays")}</Heading>
      {days.map((day, index) => {
        const name = weekdayIn(locale, day.date);
        const condition = conditionOf(day.code);
        const high = rounded(day.high_c);
        const low = rounded(day.low_c);
        const { left, width } = ranges[index] ?? { left: 50, width: 0 };
        return (
          <View
            key={day.date}
            testID={`weather-day-${index}`}
            role="img"
            accessible
            accessibilityLabel={[
              name,
              ...(condition ? [t(`weather.conditions.${condition}`)] : []),
              t("weather.rain.chanceOf", { chance: day.rain_chance }),
              t("weather.highLow", { high, low }),
            ].join(", ")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.xs,
              paddingVertical: spacing.md,
              borderTopWidth: index === 0 ? 0 : 1,
              borderColor: colors.soft,
            }}
          >
            <Text variant="label" style={{ width: "32%" }}>
              {name}
            </Text>
            <Picture
              source={WEATHER_DRAWINGS[pictureOf(day.code, true)]}
              alt=""
              style={{ width: 32, height: 32 }}
            />
            <Text
              variant="caption"
              style={{ width: 38, color: colors.focus, fontWeight: "700" }}
            >
              {percentIn(locale, day.rain_chance / 100)}
            </Text>
            <Text
              variant="bodySmall"
              style={{ width: 28, color: colors.textMuted }}
            >
              {low}°
            </Text>
            <View
              style={{
                flex: 1,
                height: MARK,
                borderRadius: radius.full,
                backgroundColor: colors.soft,
              }}
            >
              <View
                testID={`weather-day-range-${index}`}
                style={{
                  position: "absolute",
                  left: `${left}%`,
                  width: `${width}%`,
                  minWidth: MARK,
                  height: MARK,
                  borderRadius: radius.full,
                  backgroundColor: colors.next,
                }}
              />
            </View>
            <Text variant="label" style={{ width: 30, textAlign: "right" }}>
              {high}°
            </Text>
          </View>
        );
      })}
    </View>
  );
}
