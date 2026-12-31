import { usePathname } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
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
  notifyInstallPrompt,
  recordPageVisit,
  resolveInstallMode,
  subscribeInstallPrompt,
  triggerNativeInstall,
  type InstallMode,
} from "@/lib/install-prompt";

const BANNER_MAX_WIDTH = 480;
const visitedCache = new Map<string, number>();

// Start listening immediately on web so early `beforeinstallprompt` events
// are never missed before React mounts.
if (Platform.OS === "web") {
  captureInstallPrompt();
}

/**
 * The banner's store snapshot. React reads it again after each notification,
 * so everything that can change the answer is read here, not during render:
 * React Compiler keeps the result of a render-time call whose arguments are
 * the same (issue #285).
 */
function readMode(destinationId: string, pathname: string): InstallMode {
  if (Platform.OS !== "web" || typeof window === "undefined") return "none";
  const locale = barLocale(pathname);
  if (locale === null) return "none";
  const visitedCount = visitedCache.get(destinationId) ?? 0;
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
 * Closing the popup removes its buttons. If one of them holds the focus, hand
 * it to the current page's link, in the bottom bar or in the header, or to the
 * first link there on a page without one, such as the privacy page. Called
 * from the two buttons only, so a popup that goes away by itself leaves the
 * focus where it is.
 */
function handFocusToCurrentLink(): void {
  const banner = '[data-testid="install-banner"]';
  if (!document.activeElement?.closest(banner)) return;
  const link =
    document.querySelector<HTMLElement>(
      '[data-testid^="bar-"][aria-current="page"]',
    ) ?? document.querySelector<HTMLElement>('[data-testid^="bar-"]');
  link?.focus();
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
  // "none" on the server and during hydration.
  const mode = useSyncExternalStore<InstallMode>(
    subscribeInstallPrompt,
    () => readMode(destinationId, pathname),
    () => "none",
  );

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    if (barLocale(pathname) === null) return;
    const count = recordPageVisit(destinationId, pathname);
    if (visitedCache.get(destinationId) !== count) {
      visitedCache.set(destinationId, count);
      notifyInstallPrompt();
    }
  }, [destinationId, pathname]);

  const locale = barLocale(pathname);
  if (Platform.OS !== "web" || locale === null || mode === "none") return null;

  const t = createT(locale);
  const destinationName =
    destinationDefinitions.find((d) => d.id === destinationId)?.name ??
    t("common.appName");

  const handleInstall = () => {
    handFocusToCurrentLink();
    void triggerNativeInstall(destinationId);
  };

  const handleDismiss = () => {
    handFocusToCurrentLink();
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
