import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { destinationDefinitions } from "@guia-la/core/identity";
import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { getAppConfig } from "@/config/runtime";
import { createT } from "@/i18n";
import { barLocale } from "@/lib/bottom-bar";
import {
  captureInstallPrompt,
  dismissInstallPrompt,
  hasDeferredInstallPrompt,
  isInstallDismissed,
  isIosSafari,
  isStandalone,
  recordPageVisit,
  resolveInstallMode,
  subscribeInstallPrompt,
  triggerNativeInstall,
  type InstallMode,
} from "@/lib/install-prompt";

const BANNER_MAX_WIDTH = 480;

// Start listening immediately on web so early `beforeinstallprompt` events
// are never missed before React mounts.
if (Platform.OS === "web") {
  captureInstallPrompt();
}

function computeMode(destinationId: string, pathname: string): InstallMode {
  if (Platform.OS !== "web" || typeof window === "undefined") return "none";
  const locale = barLocale(pathname);
  if (locale === null) return "none";
  const visitedCount = recordPageVisit(destinationId, pathname);
  return resolveInstallMode({
    platform: Platform.OS,
    standalone: isStandalone(),
    dismissed: isInstallDismissed(destinationId),
    visitedCount,
    hasDeferredPrompt: hasDeferredInstallPrompt(),
    iosSafari: isIosSafari(),
  });
}

/**
 * Compact home-screen install offer (issue #233, web only). Appears above
 * the bottom bar after light engagement, permanently hides when refused or
 * dismissed, and shows step-by-step instructions on iOS Safari.
 */
export function InstallBanner() {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const { destinationId } = getAppConfig();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    return subscribeInstallPrompt(() => {
      setTick((value) => value + 1);
    });
  }, []);

  void tick;
  const locale = barLocale(pathname);
  const mode = computeMode(destinationId, pathname);
  if (Platform.OS !== "web" || locale === null || mode === "none") return null;

  const t = createT(locale);
  const destinationName =
    destinationDefinitions.find((d) => d.id === destinationId)?.name ??
    t("common.appName");

  const handleInstall = () => {
    void triggerNativeInstall(destinationId);
  };

  const handleDismiss = () => {
    dismissInstallPrompt(destinationId);
  };

  return (
    <View
      style={{
        backgroundColor: tokens.colors.background,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.xs,
      }}
    >
      <View
        role="status"
        accessibilityLiveRegion="polite"
        testID="install-banner"
        style={{
          alignSelf: "center",
          width: "100%",
          maxWidth: BANNER_MAX_WIDTH,
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
          borderWidth: 1,
          borderRadius: tokens.radius.md,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
          gap: tokens.spacing.xs,
        }}
      >
        <Text variant="label" style={{ color: tokens.colors.text }}>
          {t("pwa.installTitle", { destination: destinationName })}
        </Text>
        <Text variant="bodySmall" style={{ color: tokens.colors.textMuted }}>
          {mode === "ios" ? t("pwa.installIosBody") : t("pwa.installBody")}
        </Text>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: tokens.spacing.sm,
            paddingTop: tokens.spacing.xs,
          }}
        >
          {mode === "native" && (
            <Pressable
              role="button"
              accessibilityRole="button"
              testID="install-banner-action"
              onPress={handleInstall}
              style={{
                minHeight: MIN_HIT_TARGET,
                justifyContent: "center",
                paddingHorizontal: tokens.spacing.md,
                borderRadius: tokens.radius.full,
                backgroundColor: tokens.colors.primary,
              }}
            >
              <Text variant="label" style={{ color: tokens.colors.onPrimary }}>
                {t("pwa.installAction")}
              </Text>
            </Pressable>
          )}
          <Pressable
            role="button"
            accessibilityRole="button"
            testID="install-banner-dismiss"
            onPress={handleDismiss}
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
              {t("pwa.installDismiss")}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
