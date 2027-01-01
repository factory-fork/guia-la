import { Stack, ThemeProvider as NavigationThemeProvider } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";

import {
  ThemeProvider as DestinationThemeProvider,
  useTheme,
} from "@guia-la/ui";

import { BottomBar } from "@/components/bottom-bar";
import { InstallBanner } from "@/components/install-banner";
import { SharedHeaderContext } from "@/components/language-link";
import { PageArea } from "@/components/page-area";
import { SiteHeader } from "@/components/site-header";
import { UpdateBanner } from "@/components/update-banner";
import { colorModeSetting } from "@/lib/color-mode";
import { navigationThemeFor } from "@/lib/navigation-theme";
import { subscribeOfflineUpdate } from "@/lib/offline-worker";
import { getAppConfig } from "@/config/runtime";

/**
 * Root layout (kept from the template's shape, demo tabs replaced by the
 * Places journey — task 02-9). Screens render their own localized titles,
 * so the stack header stays hidden (no user-facing string lives here).
 *
 * Phase 03, task 5 cut-over: the expo-router template theme no longer
 * wraps the navigator. The design-system ThemeProvider (packages/ui)
 * wraps it with the destination preset selected by APP_VARIANT
 * (flagship/cotijuba-web → cotijuba, serra-web → serra). The native apps
 * follow the OS color scheme, the website is light (color-mode.ts);
 * screens and journey UI read all colors from useTheme() tokens, so no
 * template theme constant remains in the app.
 *
 * PR #19 review: the navigator itself still read React Navigation's light
 * DefaultTheme (transition backgrounds flashed light in dark mode), so a
 * second bridge derives its theme from the same destination tokens per
 * mode — navigation-theme.ts, no template color literal.
 */
export default function RootLayout() {
  const { destinationId } = getAppConfig();
  return (
    <DestinationThemeProvider
      initialPresetId={destinationId}
      initialModeSetting={colorModeSetting}
    >
      <TokenThemedNavigator />
    </DestinationThemeProvider>
  );
}

/** The navigator, themed from the resolved destination tokens. */
function TokenThemedNavigator() {
  const { tokens, mode } = useTheme();
  return (
    <NavigationThemeProvider value={navigationThemeFor(tokens, mode)}>
      <View style={{ flex: 1 }}>
        <SiteHeader />
        <SharedHeaderContext.Provider value={true}>
          <View style={{ flex: 1 }}>
            <PageArea>
              <Stack screenOptions={{ headerShown: false }} />
            </PageArea>
          </View>
        </SharedHeaderContext.Provider>
        <PwaNotices />
        <BottomBar />
      </View>
    </NavigationThemeProvider>
  );
}

/** Shows the update notice first so two banners never stack above the bar. */
function PwaNotices() {
  const [hasUpdate, setHasUpdate] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    return subscribeOfflineUpdate((waiting) => {
      setHasUpdate(waiting !== null);
    });
  }, []);

  if (Platform.OS !== "web") return null;
  return (
    <>
      <UpdateBanner />
      {!hasUpdate && <InstallBanner />}
    </>
  );
}
