import { View } from "react-native";

import { GridRow, Text, useTheme, WrapGrid } from "@guia-la/ui";

import { Icon, type IconName } from "@/components/icon";
import {
  needsSunNote,
  rounded,
  uvLevel,
  windName,
  type WeatherHour,
} from "@/lib/weather";
import { percentIn, type Translate } from "@/lib/weather-view";

/**
 * Four tiles (issue #228): what it feels like, the wind and where it comes
 * from, the sun and the humidity. A tile says only what the forecast holds,
 * so the sun's tile carries the sun-protection note from UV index 3 up and
 * no tile has a note of its own otherwise.
 */
export function WeatherTiles({
  hour,
  locale,
  t,
}: {
  /** The hour that holds now. */
  hour: WeatherHour;
  locale: string;
  t: Translate;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const tiles: {
    icon: IconName;
    label: string;
    value: string;
    note?: string;
  }[] = [
    {
      icon: "thermometer",
      label: t("weather.feels"),
      value: `${rounded(hour.feels_c)}°`,
    },
    {
      icon: "wind",
      label: t("weather.wind"),
      value: t("weather.windSpeed", { speed: rounded(hour.wind_kmh) }),
      note: t(`weather.windFrom.${windName(hour.wind_deg)}`),
    },
    {
      icon: "sun",
      label: t("weather.sun"),
      value: t(`weather.uv.${uvLevel(hour.uv)}`),
      note: needsSunNote(hour.uv) ? t("weather.uvNote") : undefined,
    },
    {
      icon: "drop",
      label: t("weather.humidity"),
      value: percentIn(locale, hour.humidity / 100),
    },
  ];
  return (
    // Two by two on a phone; from a tablet, as many as fit in a row.
    <WrapGrid testID="weather-tiles" min={200} style={{ gap: spacing.md }}>
      {[tiles.slice(0, 2), tiles.slice(2, 4)].map((row) => (
        <GridRow
          key={row[0]?.label}
          style={{ flexDirection: "row", gap: spacing.md }}
        >
          {row.map(({ icon, label, value, note }) => (
            // Two by two, equally wide. On a small phone the icon goes under
            // a long label.
            <View
              key={label}
              accessible
              style={{
                flexGrow: 1,
                flexShrink: 1,
                flexBasis: 0,
                minWidth: 0,
                gap: spacing.sm,
                padding: spacing.md,
                borderRadius: radius.lg,
                backgroundColor: colors.soft,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: spacing.xs,
                }}
              >
                <Text variant="bodySmall">{label}</Text>
                <Icon name={icon} color={colors.text} />
              </View>
              <Text variant="title">{value}</Text>
              {note ? (
                <Text variant="caption" style={{ color: colors.textMuted }}>
                  {note}
                </Text>
              ) : null}
            </View>
          ))}
        </GridRow>
      ))}
    </WrapGrid>
  );
}
