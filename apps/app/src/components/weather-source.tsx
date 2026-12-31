import { Link, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import { hoverFeedback, Text, useTheme } from "@guia-la/ui";

import { linkTargetStyle } from "@/lib/link-target-style";
import type { Weather } from "@/lib/weather";

/** Who made the forecast, on what terms and when, and that we round it. */
export function WeatherSource({ weather }: { weather: Weather }) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { source, timezone, fetched_at } = weather;
  const time = new Intl.DateTimeFormat(i18n.language, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(Date.parse(fetched_at));
  const link = (href: string, label: string) => (
    <Link href={href as Href} asChild>
      <Pressable {...hoverFeedback("link")} style={linkTargetStyle(tokens)}>
        <Text variant="caption" style={{ color: tokens.colors.primary }}>
          {label}
        </Text>
      </Pressable>
    </Link>
  );
  return (
    <View testID="weather-source">
      <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
        {[
          t("weather.updatedAt", { time }),
          t("weather.area"),
          t("weather.rounded"),
        ].join(" ")}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: tokens.spacing.md,
        }}
      >
        {link(source.url, t("weather.source", { source: source.name }))}
        {link(
          source.license_url,
          t("weather.license", { license: source.license }),
        )}
      </View>
    </View>
  );
}
