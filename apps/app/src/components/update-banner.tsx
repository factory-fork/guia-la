import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { createT } from "@/i18n";
import { barLocale } from "@/lib/bottom-bar";
import {
  applyOfflineUpdate,
  dismissOfflineUpdate,
  subscribeOfflineUpdate,
} from "@/lib/offline-worker";

const BANNER_MAX_WIDTH = 480;

/**
 * Small polite notice shown when a newer service worker is waiting (issue #233,
 * web only). Keeps an empty status region mounted so screen readers announce
 * the update reliably when it appears.
 */
export function UpdateBanner() {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const [hasUpdate, setHasUpdate] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    return subscribeOfflineUpdate((waiting) => {
      setHasUpdate(waiting !== null);
    });
  }, []);

  if (Platform.OS !== "web") return null;

  const locale = barLocale(pathname) ?? "en";
  const t = createT(locale);

  return (
    <View
      role="status"
      accessibilityLiveRegion="polite"
      testID="update-banner"
      style={
        hasUpdate
          ? {
              backgroundColor: tokens.colors.background,
              paddingHorizontal: tokens.spacing.md,
              paddingTop: tokens.spacing.xs,
            }
          : undefined
      }
    >
      {hasUpdate ? (
        <View
          style={{
            alignSelf: "center",
            width: "100%",
            maxWidth: BANNER_MAX_WIDTH,
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.primary,
            borderWidth: 1,
            borderRadius: tokens.radius.md,
            paddingHorizontal: tokens.spacing.md,
            paddingVertical: tokens.spacing.sm,
            gap: tokens.spacing.xs,
          }}
        >
          <Text variant="bodySmall" style={{ color: tokens.colors.text }}>
            {t("pwa.updateReady")}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: tokens.spacing.sm,
              paddingTop: tokens.spacing.xs,
            }}
          >
            <Pressable
              role="button"
              accessibilityRole="button"
              testID="update-banner-action"
              onPress={() => {
                applyOfflineUpdate();
              }}
              style={{
                minHeight: MIN_HIT_TARGET,
                justifyContent: "center",
                paddingHorizontal: tokens.spacing.md,
                borderRadius: tokens.radius.full,
                backgroundColor: tokens.colors.primary,
              }}
            >
              <Text variant="label" style={{ color: tokens.colors.onPrimary }}>
                {t("pwa.updateAction")}
              </Text>
            </Pressable>
            <Pressable
              role="button"
              accessibilityRole="button"
              testID="update-banner-dismiss"
              onPress={() => {
                dismissOfflineUpdate();
              }}
              style={{
                minHeight: MIN_HIT_TARGET,
                justifyContent: "center",
                paddingHorizontal: tokens.spacing.md,
                borderRadius: tokens.radius.full,
                borderColor: tokens.colors.border,
                borderWidth: 1,
                backgroundColor: "transparent",
              }}
            >
              <Text variant="label" style={{ color: tokens.colors.text }}>
                {t("pwa.updateDismiss")}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}
