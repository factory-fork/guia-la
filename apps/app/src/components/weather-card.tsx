import { Link, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Heading, Text, useTheme, hoverFeedback, WrapRow } from "@guia-la/ui";

import { Picture } from "@/components/picture";
import { WeatherSource } from "@/components/weather-source";
import { WEATHER_DRAWINGS } from "@/data/destination-art";
import { linkTargetStyle } from "@/lib/link-target-style";
import { hourIn } from "@/lib/river-day";
import {
  conditionOf,
  nextHours,
  nextRain,
  pictureOf,
  rainText,
  rounded,
  windName,
  type Weather,
  type WeatherHour,
} from "@/lib/weather";
import { daysAhead } from "@/lib/weather-view";

const SHOWN_HOURS = 5;
const SHOWN_DAYS = 3;

/** A day's name in the visitor's language, from the island's date. */
function dayName(locale: string, timeZone: string, date: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone,
  }).format(new Date(`${date}T12:00:00Z`));
}

/**
 * The weather on the home page (issue #228): the island's next hours and
 * days, between the river and the places to start. Rendered only when the
 * forecast is current; otherwise the page is left as it was.
 */
export function WeatherCard({
  weather,
  hour,
  now,
}: {
  weather: Weather;
  /** The hour that holds `now`. */
  hour: WeatherHour;
  now: number;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { spacing } = tokens;
  const { timezone } = weather;
  const locale = i18n.language;
  const condition = conditionOf(hour.code);
  const conditionText = condition ? t(`weather.conditions.${condition}`) : null;
  const temp = `${rounded(hour.temp_c)}°`;
  const feels = t("weather.feelsLike", { temp: rounded(hour.feels_c) });
  const rain = nextRain(weather.hours, now);
  const rainLine =
    rain &&
    rainText(rain, timezone, (key, options) => t(key, { ...options }), now);
  const hours = nextHours(weather.hours, now, SHOWN_HOURS);
  const days = daysAhead(weather.days, now, timezone).slice(0, SHOWN_DAYS);
  const wind = t("weather.windLine", {
    from: t(`weather.windFrom.${windName(hour.wind_deg)}`),
    speed: rounded(hour.wind_kmh),
  });
  const hourLabel = (at: string) =>
    t("weather.hour", { hour: hourIn(timezone, Date.parse(at)) });
  return (
    <View
      testID="weather-card"
      style={{
        marginHorizontal: spacing.lg,
        marginTop: spacing.lg,
        padding: spacing.lg,
        gap: spacing.md,
        backgroundColor: tokens.colors.soft,
        borderRadius: tokens.radius.xl,
      }}
    >
      {/* Each half keeps room for its numbers, also in large text. */}
      <WrapRow min={255} style={{ gap: spacing.md }}>
        <View style={{ gap: spacing.md }}>
          <Heading level={2} size={3}>
            {t("weather.cardTitle")}
          </Heading>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.sm,
            }}
          >
            <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
              <Text variant="display">{temp}</Text>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "baseline",
                  columnGap: spacing.sm,
                }}
              >
                <Text variant="label">{feels}</Text>
                {conditionText ? (
                  <Text
                    variant="bodySmall"
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {conditionText}
                  </Text>
                ) : null}
              </View>
            </View>
            <Picture
              source={WEATHER_DRAWINGS[pictureOf(hour.code, hour.is_day)]}
              alt=""
              style={{ width: 72, height: 72 }}
            />
          </View>
          {rainLine ? <Text variant="label">{rainLine}</Text> : null}
        </View>
        <View style={{ gap: spacing.md }}>
          <View
            testID="weather-hours-grid"
            style={{ flexDirection: "row", width: "100%" }}
          >
            {hours.map((item, index) => (
              <View
                key={item.at}
                testID={`weather-hour-${index}`}
                role="img"
                accessible
                accessibilityLabel={[
                  hourLabel(item.at),
                  `${rounded(item.temp_c)}°`,
                  t("weather.rain.chanceOf", { chance: item.rain_chance }),
                ].join(", ")}
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  minWidth: 0,
                  alignItems: "center",
                  gap: spacing.xs,
                }}
              >
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: tokens.colors.textMuted }}
                >
                  {hourLabel(item.at)}
                </Text>
                <Picture
                  source={WEATHER_DRAWINGS[pictureOf(item.code, item.is_day)]}
                  alt=""
                  style={{ width: 24, height: 24 }}
                />
                <Text variant="label" numberOfLines={1}>
                  {`${rounded(item.temp_c)}°`}
                </Text>
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: tokens.colors.primary }}
                >
                  {`${item.rain_chance}%`}
                </Text>
              </View>
            ))}
          </View>
          <View
            testID="weather-days"
            style={{
              flexDirection: "row",
              gap: spacing.xs,
              padding: spacing.sm,
              backgroundColor: tokens.colors.surface,
              borderRadius: tokens.radius.lg,
            }}
          >
            {days.map((day, index) => (
              <View
                key={day.date}
                testID={`weather-day-${index}`}
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  minWidth: 0,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.xs,
                }}
              >
                <Picture
                  source={WEATHER_DRAWINGS[pictureOf(day.code, true)]}
                  alt=""
                  style={{ width: 22, height: 22 }}
                />
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Text
                    variant="caption"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {dayName(locale, timezone, day.date)}
                  </Text>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "baseline",
                      gap: spacing.xs,
                    }}
                  >
                    <Text variant="label" numberOfLines={1}>
                      {`${rounded(day.high_c)}°`}
                    </Text>
                    <Text
                      variant="caption"
                      numberOfLines={1}
                      style={{ color: tokens.colors.textMuted }}
                    >
                      {`${rounded(day.low_c)}°`}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>
      </WrapRow>
      <Text variant="bodySmall">{wind}</Text>
      <Link href={`/${locale}/weather` as Href} asChild>
        <Pressable {...hoverFeedback("link")} style={linkTargetStyle(tokens)}>
          <Text
            variant="label"
            style={{
              color: tokens.colors.primary,
              textDecorationLine: "underline",
            }}
          >
            {t("weather.see")}
          </Text>
        </Pressable>
      </Link>
      <WeatherSource weather={weather} />
    </View>
  );
}
