import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";

import { MIN_HIT_TARGET, Text, useTheme, hoverFeedback } from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { linkTargetStyle } from "@/lib/link-target-style";

const BADGE_SIZE = 36;

/**
 * Accessible toggle button to save or remove a favorite place on the phone
 * (issue #232). Uses `aria-pressed` on `role="button"` (never `aria-selected`)
 * and keeps a 44x44 minimum hit target.
 *
 * - `icon`: circular badge for `PlaceCard`, rendered as a sibling of the link.
 * - `pill`: labeled action button for the place detail page, whose
 *   `accessibilityLabel` starts with its exact visible label (WCAG 2.5.3).
 */
export function FavoriteButton({
  placeName,
  saved,
  onToggle,
  variant = "icon",
  testID,
}: {
  placeName: string;
  saved: boolean;
  onToggle: () => void;
  variant?: "icon" | "pill";
  testID?: string;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;

  if (variant === "pill") {
    const label = saved ? t("places.favoriteSaved") : t("places.favoriteSave");
    const accessibilityLabel = saved
      ? t("places.removeFavoriteLabel", { name: placeName })
      : t("places.saveFavoriteLabel", { name: placeName });
    const bg = saved ? colors.primary : colors.soft;
    const fg = saved ? colors.onPrimary : colors.text;
    const borderColor = saved ? colors.primary : colors.border;
    return (
      <Pressable
        testID={testID}
        {...hoverFeedback("card")}
        accessibilityRole="button"
        aria-pressed={saved}
        accessibilityLabel={accessibilityLabel}
        onPress={onToggle}
        style={{
          ...StyleSheet.flatten(linkTargetStyle(tokens)),
          flexGrow: 1,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: spacing.sm,
          paddingHorizontal: tokens.spacing.lg,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor,
          backgroundColor: bg,
        }}
      >
        <Icon name="favorite" color={fg} size={22} filled={saved} />
        <Text variant="label" style={{ color: fg }}>
          {label}
        </Text>
      </Pressable>
    );
  }

  const accessibilityLabel = saved
    ? t("places.removeFavorite", { name: placeName })
    : t("places.saveFavorite", { name: placeName });
  const bg = saved ? colors.highlight : colors.bar;
  const fg = saved ? colors.onHighlight : colors.onBar;

  return (
    <Pressable
      testID={testID}
      {...hoverFeedback("card")}
      accessibilityRole="button"
      aria-pressed={saved}
      accessibilityLabel={accessibilityLabel}
      onPress={onToggle}
      style={{
        minWidth: MIN_HIT_TARGET,
        minHeight: MIN_HIT_TARGET,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: BADGE_SIZE,
          height: BADGE_SIZE,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: fg,
          backgroundColor: bg,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="favorite" color={fg} size={20} filled={saved} />
      </View>
    </Pressable>
  );
}
