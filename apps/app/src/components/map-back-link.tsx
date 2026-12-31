import { Link, type Href } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { Locale } from "@guia-la/core";
import { Text, useTheme, hoverFeedback } from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { linkTargetStyle } from "@/lib/link-target-style";

/**
 * Explicit link back to the place whose page opened the map (issue #224).
 * Outer padding lives on the wrapper so `Link asChild` always receives a
 * single flattened style object.
 */
export function MapBackLink({
  locale,
  slug,
  label,
  badge,
}: {
  locale: Locale;
  slug: string;
  label: string;
  badge?: ReactNode;
}) {
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  return (
    <View
      style={{
        paddingHorizontal: spacing.lg,
        paddingBottom: spacing.sm,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: spacing.sm,
      }}
    >
      <Link href={`/${locale}/places/${slug}` as Href} asChild>
        <Pressable
          testID="map-back-to-place"
          {...hoverFeedback("link")}
          accessibilityLabel={label}
          style={{
            ...StyleSheet.flatten(linkTargetStyle(tokens)),
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.xs,
            paddingRight: spacing.sm,
          }}
        >
          <Icon name="back" color={colors.primary} size={20} />
          <Text variant="label" style={{ color: colors.primary }}>
            {label}
          </Text>
        </Pressable>
      </Link>
      {badge}
    </View>
  );
}
