import { Link, usePathname, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { destinationDefinitions } from "@guia-la/core/identity";
import {
  LAYOUT,
  MIN_HIT_TARGET,
  onBarRing,
  PageColumn,
  Text,
  useTheme,
  headerColumn,
  hoverFeedback,
} from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { LanguageLink } from "@/components/language-link";
import { getAppConfig } from "@/config/runtime";
import { useOnline } from "@/hooks/use-online";
import { useIsWideScreen } from "@/hooks/use-wide-screen";
import { createT } from "@/i18n";
import { activeItem, BAR_ITEMS, barLocale } from "@/lib/bottom-bar";
import { useVisibleWidgets } from "@/lib/visible-widgets";

/**
 * Shared top header on every localized page (issue #218): destination name,
 * optional offline badge, top navigation links on wide screens (`>= 768px`),
 * and the same-page language switcher.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  const { destinationId } = getAppConfig();
  const widgets = useVisibleWidgets(destinationId);
  const online = useOnline();
  const isWide = useIsWideScreen();
  const locale = barLocale(pathname);
  // The header can lay out again while the window keeps its size (the offline
  // badge appears, the navigation wraps); the language menu measures its
  // button again whenever this changes. `null` until the first layout keeps
  // the static export and the first render unchanged.
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);

  if (locale === null) return null;

  const t = createT(locale);
  const active = activeItem(pathname);
  const destinationName =
    destinationDefinitions.find((d) => d.id === destinationId)?.name ??
    t("common.appName");
  const items = BAR_ITEMS.filter(
    ({ widget }) => widget === undefined || Object.hasOwn(widgets, widget),
  );

  return (
    <View
      role="banner"
      testID="site-header"
      {...onBarRing}
      onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
      style={{
        position: "relative",
        zIndex: 20,
        backgroundColor: tokens.colors.bar,
        paddingTop: Math.max(insets.top, tokens.spacing.xs),
        paddingBottom: tokens.spacing.xs,
        // A phone on its side puts a notch on one side: keep the header's
        // content clear of it, never closer than the base spacing.
        paddingLeft: Math.max(insets.left, tokens.spacing.lg),
        paddingRight: Math.max(insets.right, tokens.spacing.lg),
      }}
    >
      <PageColumn
        {...headerColumn}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: tokens.spacing.sm,
          // A tablet's app has no stylesheet to widen it.
          ...(isWide && { maxWidth: LAYOUT.content }),
        }}
      >
        <Link href={`/${locale}` as Href} asChild>
          <Pressable
            {...hoverFeedback("link")}
            style={{
              flex: isWide ? undefined : 1,
              flexShrink: 1,
              minHeight: MIN_HIT_TARGET,
              justifyContent: "center",
              paddingRight: isWide ? tokens.spacing.md : 0,
            }}
          >
            <Text
              variant="heading"
              numberOfLines={1}
              style={{ color: tokens.colors.onBar }}
            >
              {destinationName}
            </Text>
          </Pressable>
        </Link>

        {isWide ? (
          <View
            role="navigation"
            aria-label={t("nav.label")}
            testID="top-nav"
            style={{
              flex: 1,
              flexDirection: "row",
              // Large text needs more than one row.
              flexWrap: "wrap",
              alignItems: "center",
              gap: tokens.spacing.xs,
            }}
          >
            {items.map(({ id, labelKey, path }) => {
              const on = id === active;
              const color = on
                ? tokens.colors.onHighlight
                : tokens.colors.onBar;
              return (
                <Link key={id} href={`/${locale}${path}` as Href} asChild>
                  <Pressable
                    testID={`bar-${id}`}
                    {...hoverFeedback("card")}
                    aria-current={on ? "page" : undefined}
                    accessibilityState={{ selected: on }}
                    style={{
                      minHeight: MIN_HIT_TARGET,
                      maxWidth: "100%",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: tokens.spacing.xs,
                      paddingHorizontal: tokens.spacing.md,
                      borderRadius: tokens.radius.full,
                      backgroundColor: on
                        ? tokens.colors.highlight
                        : "transparent",
                    }}
                  >
                    <Icon name={id} color={color} size={18} />
                    <Text
                      variant="label"
                      numberOfLines={1}
                      style={{ color, flexShrink: 1 }}
                    >
                      {t(labelKey)}
                    </Text>
                  </Pressable>
                </Link>
              );
            })}
          </View>
        ) : null}

        {!online ? (
          <View
            testID="offline-badge"
            role="status"
            accessibilityLiveRegion="polite"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: tokens.spacing.xs,
              paddingHorizontal: tokens.spacing.sm,
              paddingVertical: tokens.spacing.xs,
              borderRadius: tokens.radius.full,
              borderWidth: 1,
              borderColor: tokens.colors.warning,
              backgroundColor: tokens.colors.surface,
            }}
          >
            <View
              style={{
                width: tokens.spacing.sm,
                height: tokens.spacing.sm,
                borderRadius: tokens.radius.full,
                backgroundColor: tokens.colors.warning,
              }}
            />
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: tokens.colors.text, fontWeight: "700" }}
            >
              {t("nav.offline")}
            </Text>
          </View>
        ) : null}

        <LanguageLink
          locale={locale}
          variant="menu"
          headerHeight={headerHeight}
        />
      </PageColumn>
    </View>
  );
}
