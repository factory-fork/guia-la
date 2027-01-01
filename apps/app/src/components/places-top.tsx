import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, ScrollView, View } from "react-native";

import type { CategoryId, DestinationData, Locale } from "@guia-la/core";
import {
  Heading,
  hoverFeedback,
  MIN_HIT_TARGET,
  placesMarks,
  Text,
  TextInput,
  textWidth,
  useTheme,
} from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { LanguageLink } from "@/components/language-link";

/**
 * The top that the places list and its map share (issue #221): the title, the
 * switch between the two, and the kinds. The switch is two links, so each
 * view has its own address and works before the page's code runs.
 */
export function PlacesTop({
  title,
  view,
  kind,
  saved = false,
  searchQuery,
}: {
  title: string;
  view: "list" | "map";
  /** The open kind goes along to the other view. */
  kind: string | null;
  /** Whether the favorites filter goes along to the other view. */
  saved?: boolean;
  /** The active search query goes along to the other view. */
  searchQuery?: string;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const locale = i18n.language as Locale;
  const params = new URLSearchParams();
  if (kind !== null) params.set("kind", kind);
  if (saved) params.set("saved", "1");
  const trimmedQuery = searchQuery?.trim();
  if (trimmedQuery) params.set("q", trimmedQuery);
  const search = params.toString();
  const query = search ? `?${search}` : "";
  const views = [
    { id: "list", path: "/places" },
    { id: "map", path: "/widgets/places" },
  ] as const;
  return (
    <View style={{ gap: spacing.md, padding: spacing.lg }}>
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}
      >
        <Heading level={1} style={{ flex: 1 }}>
          {title}
        </Heading>
        <LanguageLink locale={locale} variant="link" />
      </View>
      <View
        {...textWidth}
        role="navigation"
        aria-label={t("places.views")}
        style={{
          flexDirection: "row",
          padding: spacing.xs,
          borderRadius: radius.xl,
          backgroundColor: colors.soft,
        }}
      >
        {views.map(({ id, path }) => {
          const on = id === view;
          const color = on ? colors.onBar : colors.text;
          return (
            <Link key={id} href={`/${locale}${path}${query}` as Href} asChild>
              <Pressable
                testID={`${id}-link`}
                {...hoverFeedback("card")}
                aria-current={on ? "page" : undefined}
                accessibilityState={{ selected: on }}
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  minHeight: MIN_HIT_TARGET,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: spacing.sm,
                  borderRadius: radius.lg,
                  backgroundColor: on ? colors.bar : "transparent",
                }}
              >
                <Icon name={id} color={color} size={20} />
                <Text variant="label" style={{ color }}>
                  {t(`places.${id}`)}
                </Text>
              </Pressable>
            </Link>
          );
        })}
      </View>
    </View>
  );
}

/** The search input shared by the places list and its map. */
export function PlaceSearchInput({
  value,
  onChangeText,
}: {
  value: string;
  onChangeText: (next: string) => void;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;
  return (
    <View
      style={{
        paddingHorizontal: spacing.lg,
        paddingBottom: spacing.sm,
      }}
    >
      <TextInput
        testID="places-search"
        accessibilityLabel={t("places.search")}
        placeholder={t("places.searchHint")}
        value={value}
        onChangeText={onChangeText}
        inputMode="search"
        autoCorrect={false}
        style={{ paddingLeft: 48, borderRadius: radius.full }}
      />
      <View
        style={{
          position: "absolute",
          left: spacing.lg + 14,
          top: (MIN_HIT_TARGET - 22) / 2,
          pointerEvents: "none",
        }}
      >
        <Icon name="search" color={colors.text} size={22} />
      </View>
    </View>
  );
}

/** On native, expose toggle state since RN does not map `aria-pressed`. */
export function toggleAccessibilityState(
  platform: string,
  active: boolean,
): { selected: boolean } | undefined {
  return platform === "web" ? undefined : { selected: active };
}

/** What a focus ring needs around a chip. */
const RING_ROOM = 6;

/** The kinds that have a place, one tap each, all of them, and favorites. */
export function KindChips({
  categories,
  places,
  kind,
  onPick,
  saved = false,
  savedCount = 0,
  onToggleSaved,
}: Pick<DestinationData, "categories" | "places"> & {
  kind: string | null;
  onPick: (kind: string | null) => void;
  saved?: boolean;
  savedCount?: number;
  onToggleSaved?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const locale = i18n.language as Locale;
  const used = kindsOf({ categories, places });
  const showKinds = used.length >= 2;
  if (!showKinds && !onToggleSaved) return null;
  const chips: { id: string | null; label: string; icon?: CategoryId }[] = [
    { id: null, label: t("places.allKinds") },
    ...used.map(({ id, label }) => ({ id, label: label[locale], icon: id })),
  ];
  const savedColor = saved ? colors.onPrimary : colors.text;
  const savedLabel =
    savedCount > 0
      ? t("places.favoritesCount", { count: savedCount })
      : t("places.favorites");
  return (
    <ScrollView
      {...placesMarks.kinds}
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      // The room above is for the focus ring, which the scroller would cut off.
      style={{ flexGrow: 0, marginTop: -RING_ROOM }}
      contentContainerStyle={{
        gap: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingTop: RING_ROOM,
        paddingBottom: spacing.md,
      }}
    >
      {onToggleSaved ? (
        <Pressable
          {...hoverFeedback("card")}
          testID="filter-favorites"
          accessibilityRole="button"
          accessibilityState={toggleAccessibilityState(Platform.OS, saved)}
          aria-pressed={saved}
          onPress={onToggleSaved}
          style={{
            minHeight: MIN_HIT_TARGET,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.xs,
            paddingHorizontal: spacing.lg,
            borderRadius: radius.full,
            backgroundColor: saved ? colors.primary : colors.soft,
          }}
        >
          <Icon name="favorite" color={savedColor} size={20} filled={saved} />
          <Text variant="label" style={{ color: savedColor }}>
            {savedLabel}
          </Text>
        </Pressable>
      ) : null}
      {showKinds ? (
        <View
          role="radiogroup"
          aria-label={t("places.kinds")}
          style={{ flexDirection: "row", gap: spacing.sm }}
        >
          {chips.map(({ id, label, icon }) => {
            const on = id === kind;
            const kindColor = icon ? tokens.kinds[icon] : null;
            const chipBackground = on
              ? (kindColor?.background ?? colors.highlight)
              : colors.soft;
            const textColor = on
              ? (kindColor?.foreground ?? colors.onHighlight)
              : colors.text;
            return (
              <Pressable
                key={id ?? "all"}
                {...hoverFeedback("card")}
                testID={`kind-${id ?? "all"}`}
                role="radio"
                aria-checked={on}
                onPress={() => onPick(id)}
                style={{
                  minHeight: MIN_HIT_TARGET,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.xs,
                  paddingHorizontal: spacing.lg,
                  borderRadius: radius.full,
                  backgroundColor: chipBackground,
                }}
              >
                {icon && kindColor ? (
                  on ? (
                    <Icon name={icon} color={kindColor.foreground} size={18} />
                  ) : (
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: radius.full,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: kindColor.background,
                      }}
                    >
                      <Icon
                        name={icon}
                        color={kindColor.foreground}
                        size={14}
                      />
                    </View>
                  )
                ) : null}
                <Text variant="label" style={{ color: textColor }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The kinds with at least one place, in the destination's own order. */
export function kindsOf({
  categories,
  places,
}: Pick<DestinationData, "categories" | "places">) {
  return categories.filter(({ id }) =>
    places.some(({ category }) => category === id),
  );
}
