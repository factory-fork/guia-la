import type { ReactNode } from "react";
import { View } from "react-native";

import type { Locale } from "@guia-la/core";
import {
  BandTime,
  EmptyState,
  Heading,
  roundedWide,
  Skeleton,
  Text,
  useTheme,
} from "@guia-la/ui";

import { BackButton } from "@/components/back-button";
import { LanguageLink } from "@/components/language-link";
import { Picture } from "@/components/picture";
import { WEATHER_DRAWINGS, WEATHER_SKY } from "@/data/destination-art";
import type { Translate } from "@/lib/weather-view";
import {
  conditionOf,
  rainText,
  rounded,
  type Rain,
  type WeatherDay,
  type WeatherHour,
  type WeatherPicture,
} from "@/lib/weather";

/**
 * The sky at the top of the weather page (issue #228), as the owner drew it:
 * the way back, the title and the language over our own drawing, with what
 * the forecast says about now.
 *
 * The drawing stretches with the words, so the hills keep their place at the
 * bottom however many lines a language takes. It holds nothing that has to
 * stay round: the picture of the present weather is laid over it at the
 * right, where the words leave it room, and only when there is a forecast.
 */

/** The room the hills and their palms take under what the sky says. */
const HILLS = 92;
/** The scene keeps this height while the forecast loads or cannot be shown. */
const SCENE = 392;
/** How much of the width the words may take; the rest is the sun's. */
const WORDS = "62%";

export function WeatherSky({
  locale,
  title,
  back,
  picture,
  children,
  rain,
}: {
  locale: Locale;
  title: string;
  back: string;
  /** The present weather, when it is known. */
  picture: WeatherPicture | null;
  /** What the sky says under its title: the forecast, a skeleton or a message. */
  children?: ReactNode;
  /** The dark box with the next rain, between the words and the hills. */
  rain?: ReactNode;
}) {
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  return (
    <View
      {...roundedWide}
      style={{
        position: "relative",
        overflow: "hidden",
        minHeight: SCENE,
        backgroundColor: colors.surface,
      }}
    >
      <Picture
        source={WEATHER_SKY}
        alt=""
        eager
        fit="fill"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
        }}
      />
      {picture ? (
        <Picture
          source={WEATHER_DRAWINGS[picture]}
          alt=""
          eager
          style={{
            position: "absolute",
            top: 68,
            right: "4%",
            width: "42%",
            // Clear of the dark box under it.
            maxWidth: 140,
            aspectRatio: 1,
          }}
        />
      ) : null}
      <View
        testID="weather-sky"
        style={{ padding: spacing.lg, paddingBottom: 0 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
          }}
        >
          <BackButton href={`/${locale}`} label={back} />
          <Heading level={1} style={{ flex: 1, color: colors.bar }}>
            {title}
          </Heading>
          <LanguageLink locale={locale} />
        </View>
        {children}
      </View>
      {rain}
      <View style={{ height: HILLS }} />
    </View>
  );
}

/** The temperature now, what the sky is doing, and today's high and low. */
export function WeatherNow({
  hour,
  day,
  t,
}: {
  hour: WeatherHour;
  /** The forecast's entry for today, when it has one. */
  day: WeatherDay | null;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  const condition = conditionOf(hour.code);
  const words = { color: colors.bar };
  return (
    <View style={{ maxWidth: WORDS, gap: spacing.xs, paddingTop: spacing.sm }}>
      <BandTime style={words}>{rounded(hour.temp_c)}°</BandTime>
      {condition ? (
        <Text variant="body" style={words}>
          {t(`weather.conditions.${condition}`)}
        </Text>
      ) : null}
      {day ? (
        <Text variant="bodySmall" style={words}>
          {t("weather.highLow", {
            high: rounded(day.high_c),
            low: rounded(day.low_c),
          })}
        </Text>
      ) : null}
    </View>
  );
}

/** The dark box: one sentence on the next rain, and its highest chance. */
export function WeatherRain({
  rain,
  now,
  timeZone,
  t,
}: {
  rain: Rain;
  /** The server's time: the sentence names tomorrow by it. */
  now: number;
  timeZone: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  return (
    <View
      testID="weather-rain"
      style={{
        gap: spacing.xs,
        marginHorizontal: spacing.lg,
        marginTop: spacing.lg,
        padding: spacing.lg,
        borderRadius: radius.xl,
        backgroundColor: colors.bar,
      }}
    >
      <Text variant="body" style={{ color: colors.onBar, fontWeight: "700" }}>
        {rainText(rain, timeZone, t, now)}
      </Text>
      {rain.kind === "none" ? null : (
        <Text variant="bodySmall" style={{ color: colors.onBar }}>
          {t("weather.rain.chance", { chance: rain.chance })}
        </Text>
      )}
    </View>
  );
}

/** The forecast's shape while it is read: the number, the words and the box. */
export function WeatherWaiting({ label }: { label: string }) {
  const { tokens } = useTheme();
  const { spacing } = tokens;
  return (
    // One announcement for the whole group: the blocks themselves stay out
    // of the accessibility tree (see Skeleton's label prop).
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{ gap: spacing.sm, paddingTop: spacing.lg }}
    >
      <Skeleton width="42%" height={76} radius="md" />
      <Skeleton width="48%" radius="md" />
      <Skeleton width={WORDS} radius="md" />
      <Skeleton height={72} radius="xl" />
    </View>
  );
}

/** Why there are no numbers, and the way to ask again. */
export function WeatherMissing({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  return (
    // On the page's own color: its text may be light, and the sky is too.
    <View
      style={{
        marginTop: spacing.xl,
        borderRadius: radius.xl,
        backgroundColor: colors.background,
      }}
    >
      <EmptyState title={message} actionLabel={retryLabel} onAction={onRetry} />
    </View>
  );
}
