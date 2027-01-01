import { Link, usePathname, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MIN_HIT_TARGET, Text, useTheme, onBarRing } from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { getAppConfig } from "@/config/runtime";
import { useIsWideScreen } from "@/hooks/use-wide-screen";
import { createT } from "@/i18n";
import { activeItem, BAR_ITEMS, barLocale } from "@/lib/bottom-bar";
import { useVisibleWidgets } from "@/lib/visible-widgets";

/** Wide enough for four labels, and no wider on a computer. */
const BAR_WIDTH = 480;

/**
 * The guide's main links (issue #218), under every page that has a language on
 * narrow screens. On wide screens (`>= 768px`), the same links move into
 * `SiteHeader`. It takes its own room instead of floating over the page, so
 * the last line of a page is never behind it.
 */
export function BottomBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  const widgets = useVisibleWidgets(getAppConfig().destinationId);
  const isWide = useIsWideScreen();
  const locale = barLocale(pathname);
  if (locale === null || isWide) return null;
  const t = createT(locale);
  const active = activeItem(pathname);
  const items = BAR_ITEMS.filter(
    ({ widget }) => widget === undefined || Object.hasOwn(widgets, widget),
  );
  return (
    <View
      role="navigation"
      aria-label={t("nav.label")}
      testID="bottom-bar"
      {...onBarRing}
      style={{
        backgroundColor: tokens.colors.background,
        paddingTop: tokens.spacing.xs,
        paddingBottom: Math.max(insets.bottom, tokens.spacing.sm),
        paddingHorizontal: tokens.spacing.md,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignSelf: "center",
          width: "100%",
          maxWidth: BAR_WIDTH,
          padding: 6,
          borderRadius: tokens.radius.full,
          backgroundColor: tokens.colors.bar,
        }}
      >
        {items.map(({ id, labelKey, path }) => {
          const on = id === active;
          const color = on ? tokens.colors.onHighlight : tokens.colors.onBar;
          return (
            <Link key={id} href={`/${locale}${path}` as Href} asChild>
              <Pressable
                testID={`bar-${id}`}
                aria-current={on ? "page" : undefined}
                // What VoiceOver and TalkBack say; the web has aria-current.
                accessibilityState={{ selected: on }}
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  minHeight: MIN_HIT_TARGET,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingVertical: 5,
                  borderRadius: tokens.radius.full,
                  backgroundColor: on ? tokens.colors.highlight : "transparent",
                }}
              >
                <Icon name={id} color={color} />
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{ color, fontWeight: "700" }}
                >
                  {t(labelKey)}
                </Text>
              </Pressable>
            </Link>
          );
        })}
      </View>
    </View>
  );
}
