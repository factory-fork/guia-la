import { Link, useLocalSearchParams } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import {
  resolveContent,
  type DestinationData,
  type Locale,
} from "@guia-la/core";
import {
  Button,
  Column,
  hoverFeedback,
  LAYOUT,
  PageColumn,
  placesMarks,
  Text,
  useTheme,
} from "@guia-la/ui";

import {
  EmptyView,
  ErrorView,
  LoadingView,
  OfflineHint,
} from "@/components/journey-ui";
import { NotFoundView } from "@/components/not-found-view";
import { PlaceCard } from "@/components/place-card";
import {
  KindChips,
  kindsOf,
  PlaceSearchInput,
  PlacesTop,
} from "@/components/places-top";
import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import { StillMap } from "@/components/still-map";
import type { DestinationKey } from "@/config/env";
import { getJourneyDataset } from "@/data/destination";
import { DRAWN_MAPS } from "@/data/destination-art";
import { MAP_AREAS } from "@/data/map-area";
import { registry } from "@/generated/registry";
import { useDestination } from "@/hooks/use-destination";
import { useFavorites } from "@/hooks/use-favorites";
import { useFeaturedCard } from "@/hooks/use-featured-card";
import {
  useClearPlaceFilters,
  useKind,
  useSavedFilter,
  useSyncedPlaceQuery,
} from "@/hooks/use-kind";
import { useWhereIAm } from "@/hooks/use-where-i-am";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { filterActiveFavoriteIds } from "@/lib/favorites";
import { linkTargetStyle } from "@/lib/link-target-style";
import { nearestFirst } from "@/lib/nearby";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import {
  CONNECTED_WIDGETS,
  useVisibleWidgets,
  widgetTitleKey,
} from "@/lib/visible-widgets";

/**
 * Places list (task 02-9): /<locale>/places — one static page per locale.
 * Every place is a link in the exported page, whatever is picked later. The
 * search and the kinds work on the page itself, so also without a signal.
 */

type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const rawLocale = String(params.locale);
  if (!isLocale(rawLocale)) return {};
  const locale: Locale = rawLocale;

  const dataset = getJourneyDataset();
  if (!dataset.ok) return {};
  const { destination } = dataset.value;

  const t = createT(locale);
  const title = t("meta.placesTitle", { destination: destination.name });
  const description = t("meta.placesDescription", {
    destination: destination.name,
  });
  return {
    title,
    description,
    alternates: {
      // x-default is the list in the destination's own language, as on the
      // place pages; the language picker belongs to the home pages.
      languages: languageAlternates(
        (l) => `/${l}/places`,
        `/${destination.defaultLocale}/places`,
      ),
    },
    openGraph: {
      title,
      description,
      locale: ogLocale(locale),
      alternateLocale: ogAlternateLocales(locale),
      type: "website",
      images: [destinationOgImage],
    },
  };
}

export default function PlacesList() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) {
    return <NotFoundView />;
  }
  return (
    <LocaleProvider locale={locale}>
      <ListContent />
    </LocaleProvider>
  );
}

function ListContent() {
  const { state, retry } = useDestination();
  return (
    <Screen>
      <OfflineHint visible={state.offline} />
      {state.status !== "loaded" && (
        // These states keep a text's width on a wide screen.
        <PageColumn width="text" style={{ maxWidth: "100%" }}>
          {state.status === "loading" && <LoadingView />}
          {state.status === "empty" && <EmptyView />}
          {state.status === "error" && state.error && (
            <ErrorView error={state.error} retry={retry} />
          )}
        </PageColumn>
      )}
      {state.status === "loaded" && state.data && <Places data={state.data} />}
    </Screen>
  );
}

function Places({
  data: { destination, categories, places },
}: {
  data: DestinationData;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language as Locale;
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  const [asked, pick] = useKind();
  const [savedOnly, setSavedOnly] = useSavedFilter();
  const [query, setQuery, resetQuery] = useSyncedPlaceQuery();
  const clearFilters = useClearPlaceFilters();
  const { favoriteIds, isFavorite, toggleFavorite } = useFavorites(
    destination.id,
  );
  // Ignore stored IDs for places that are no longer in the dataset.
  const activeFavoriteIds = new Set(
    filterActiveFavoriteIds(favoriteIds, new Set(places.map(({ id }) => id))),
  );
  const savedCount = activeFavoriteIds.size;
  // A kind that no place has can only come from an old link: show the list.
  const kind =
    kindsOf({ categories, places }).find(({ id }) => id === asked)?.id ?? null;
  const candidates = savedOnly
    ? places.filter(({ id }) => activeFavoriteIds.has(id))
    : places;
  const filtered = registry.places.filterPlaces(
    candidates.map((place) => ({
      ...resolveContent(place, locale, destination.defaultLocale),
      category: place.category,
      kind: categories.find(({ id }) => id === place.category)?.label[locale],
      place,
    })),
    { query, category: kind ?? undefined },
  );
  // Knowing where the visitor is reorders the same places; without it the
  // list keeps exactly the order it has always had.
  const where = useWhereIAm();
  const shown = where.position
    ? nearestFirst(where.position, filtered, ({ place }) => place.location)
    : filtered;
  const { featured, scrollProps, columnRef, listProps, cardProps } =
    useFeaturedCard(
      shown.map(({ place }) => place.id),
      spacing.md,
    );
  // The width of the page as measured; 0 in the exported page.
  const [pageWidth, setPageWidth] = useState(0);
  // The place whose card the visitor points at or has focused.
  const [pointed, setPointed] = useState<string>();
  const [focused, setFocused] = useState<string>();
  // A card that leaves the list says no goodbye.
  const gone = (slug: string | undefined) =>
    slug !== undefined && !shown.some(({ place }) => place.slug === slug);
  if (gone(pointed)) setPointed(undefined);
  if (gone(focused)) setFocused(undefined);
  const drawnMap = DRAWN_MAPS[destination.id as DestinationKey];
  const emptyText =
    savedOnly && savedCount === 0
      ? t("places.noFavorites")
      : t("places.noMatch");
  return (
    // Plain ScrollView + map (no virtualization): a virtualized list
    // renders only its initial window in the static export, dropping
    // detail links from the raw HTML beyond ~10 places (PR #14 review).
    // The a11y:app gate depends on this test ID to find the list.
    <ScrollView
      testID="places-list"
      keyboardShouldPersistTaps="handled"
      {...scrollProps}
      onLayout={(event) => {
        setPageWidth(event.nativeEvent.layout.width);
        scrollProps.onLayout(event);
      }}
    >
      <PageColumn>
        <View ref={columnRef} {...placesMarks.page}>
          <PlacesTop
            title={t("places.listTitle", { destination: destination.name })}
            view="list"
            kind={kind}
            saved={savedOnly}
            searchQuery={query}
          />
          <PlaceSearchInput value={query} onChangeText={setQuery} />
          <KindChips
            categories={categories}
            places={places}
            kind={kind}
            onPick={pick}
            saved={savedOnly}
            savedCount={savedCount}
            onToggleSaved={() => setSavedOnly(!savedOnly)}
          />

          <View
            {...placesMarks.list}
            style={{ gap: spacing.md, paddingHorizontal: spacing.lg }}
            {...listProps}
          >
            <Text
              variant="bodySmall"
              accessibilityLiveRegion="polite"
              style={{ color: colors.textMuted }}
            >
              {shown.length === 0
                ? emptyText
                : t("places.count", { count: shown.length })}
              {where.position && shown.length > 0
                ? ` · ${t("places.nearestFirst")}`
                : ""}
            </Text>
            {shown.length === 0 ? (
              <Button
                variant="secondary"
                label={t("places.clear")}
                onPress={() => {
                  resetQuery();
                  clearFilters();
                }}
              />
            ) : null}
            {shown.map(({ place }, index) => {
              const card = cardProps(index);
              return (
                <PlaceCard
                  key={place.id}
                  place={place}
                  defaultLocale={destination.defaultLocale}
                  kind={
                    categories.find(({ id }) => id === place.category)?.label[
                      locale
                    ]
                  }
                  {...card}
                  // Not onPointerEnter: a list that scrolls under a still
                  // mouse enters card after card without pointing at one.
                  onPointerMove={() => setPointed(place.slug)}
                  onPointerLeave={() => setPointed(undefined)}
                  onFocus={(event) => {
                    setFocused(place.slug);
                    card.onFocus?.(event);
                  }}
                  onBlur={() => setFocused(undefined)}
                  saved={isFavorite(place.id)}
                  onToggleFavorite={() => toggleFavorite(place.id)}
                />
              );
            })}
            <View style={{ paddingTop: spacing.md }}>
              <registry.places.SaveOffline
                locale={locale}
                bounds={MAP_AREAS[destination.id].bounds}
                t={createT(locale)}
              />
            </View>
          </View>
          {/* Web only: the native apps have no stylesheet to hide it. */}
          {Platform.OS === "web" && drawnMap ? (
            <Column
              sticky
              {...placesMarks.aside}
              // Shown by layoutCss, beside the list.
              style={{ display: "none" }}
            >
              <StillMap
                map={drawnMap}
                name={destination.name}
                places={shown.map(({ place }) => place)}
                defaultLocale={destination.defaultLocale}
                eager={false}
                // Beside the list from `wide` on; until then only a picture.
                // `repeated` keeps the second set of links to every place out
                // of the Tab order and away from screen readers.
                linked={pageWidth >= LAYOUT.wide}
                repeated
                lit={[shown[featured]?.place.slug, pointed, focused]}
              />
            </Column>
          ) : null}
          <View {...placesMarks.foot}>
            <WidgetLinks locale={locale} destination={destination.id} />
            <View style={{ paddingHorizontal: spacing.lg }}>
              <SiteLinks locale={locale} />
            </View>
          </View>
        </View>
      </PageColumn>
    </ScrollView>
  );
}

function WidgetLinks({
  locale,
  destination,
}: {
  locale: Locale;
  destination: DestinationKey;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  // Same visible set as the root page: narrow the composed registry to this
  // destination on every platform. The flagship profile (used by phone
  // builds) holds every destination's widgets together, so native cannot
  // rely on the registry already being one destination's.
  const visibleWidgets = useVisibleWidgets(destination);
  // Only connected screens: a placeholder has nothing to show and no way
  // back. The map of the places widget has its own link above.
  const linked = Object.entries(visibleWidgets).filter(
    ([id]) => id !== "places" && CONNECTED_WIDGETS.includes(id),
  );
  if (linked.length === 0) return null;
  return (
    <View
      style={{
        gap: tokens.spacing.xs,
        paddingHorizontal: tokens.spacing.lg,
        paddingTop: tokens.spacing.lg,
      }}
    >
      {linked.map(([id, widget]) => (
        <Link key={id} href={`/${locale}/widgets/${id}`} asChild>
          <Pressable
            testID={`widget-link-${id}`}
            {...hoverFeedback("link")}
            style={linkTargetStyle(tokens)}
          >
            <Text variant="body" style={{ color: tokens.colors.primary }}>
              {t(widgetTitleKey(id, widget))}
            </Text>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}
