import { useRouter } from "expo-router";
import type { ComponentType, ReactNode } from "react";
import { View } from "react-native";

import { resolveContent, type CategoryId, type Locale } from "@guia-la/core";
import { Button, Text, useTheme } from "@guia-la/ui";

import {
  EmptyView,
  ErrorView,
  LoadingView,
  OfflineHint,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { MapBackLink } from "@/components/map-back-link";
import {
  KindChips,
  kindsOf,
  PlaceSearchInput,
  PlacesTop,
} from "@/components/places-top";
import { Screen } from "@/components/screen";
import { StillMap } from "@/components/still-map";
import { getAppConfig } from "@/config/runtime";
import { DRAWN_MAPS } from "@/data/destination-art";
import { MAP_AREAS, type MapArea } from "@/data/map-area";
import { useDestination } from "@/hooks/use-destination";
import { useFavorites } from "@/hooks/use-favorites";
import {
  useAskedPlace,
  useClearPlaceFilters,
  useKind,
  useSavedFilter,
  useSyncedPlaceQuery,
} from "@/hooks/use-kind";
import { useWhereIAm } from "@/hooks/use-where-i-am";
import { LocaleProvider } from "@/i18n/provider";
import { filterActiveFavoriteIds } from "@/lib/favorites";

type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The places widget as this host uses it (see local-services.tsx). */
export interface PlacesWidget {
  PlacesMap: ComponentType<
    MapArea & {
      places: readonly {
        slug: string;
        name: string;
        category?: string;
        categoryId?: CategoryId;
        summary?: string;
        location: { lat: number; lng: number };
      }[];
      t: Translate;
      onOpenPlace: (slug: string) => void;
      header?: ReactNode;
      focus?: string;
      drawing?: ReactNode;
      whereIAm?: {
        canLocate: boolean;
        status: "idle" | "locating" | "refused" | "unavailable";
        position?: { lat: number; lng: number };
        answers: number;
        locate: () => void;
      };
    }
  >;
  filterPlaces: <
    T extends {
      name: string;
      summary: string;
      category: string;
      kind?: string;
    },
  >(
    places: readonly T[],
    options: { query: string; category?: string },
  ) => T[];
}

export interface PlacesHostProps {
  locale: Locale;
  t: Translate;
  widget: PlacesWidget;
}

/**
 * The map, the other view of the places list (issue #221): every place of the places list as a pin. It reads the same
 * bundled dataset as the list, so it needs no request of its own and the two
 * can never disagree.
 */
export default function PlacesHost(props: PlacesHostProps) {
  return (
    <LocaleProvider locale={props.locale}>
      <Screen testID="places-host">
        <HostBody {...props} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: PlacesHostProps) {
  const router = useRouter();
  const { tokens } = useTheme();
  const place = useAskedPlace();
  const [asked, pick] = useKind();
  const [savedOnly, setSavedOnly] = useSavedFilter();
  const [query, setQuery, resetQuery] = useSyncedPlaceQuery();
  const clearFilters = useClearPlaceFilters();
  const { state, retry } = useDestination();
  const whereIAm = useWhereIAm();
  const { destinationId } = getAppConfig();
  const { favoriteIds } = useFavorites(
    state.data?.destination.id ?? destinationId,
  );
  if (state.status === "loading") return <LoadingView />;
  if (state.status === "empty") return <EmptyView />;
  if (state.status === "error" && state.error) {
    return <ErrorView error={state.error} retry={retry} />;
  }
  if (!state.data) return null;
  const { destination, categories, places } = state.data;
  const activeFavoriteIds = new Set(
    filterActiveFavoriteIds(favoriteIds, new Set(places.map(({ id }) => id))),
  );
  const savedCount = activeFavoriteIds.size;
  const kind =
    kindsOf({ categories, places }).find(({ id }) => id === asked)?.id ?? null;
  const candidates = savedOnly
    ? places.filter(({ id }) => activeFavoriteIds.has(id))
    : places;
  const filtered = widget.filterPlaces(
    candidates.map((place) => ({
      ...resolveContent(place, locale, destination.defaultLocale),
      category: place.category,
      kind: categories.find(({ id }) => id === place.category)?.label[locale],
      place,
    })),
    { query, category: kind ?? undefined },
  );
  const shown = filtered.map(({ place }) => place);
  const drawn = DRAWN_MAPS[destinationId];
  // Match against all loaded places so filters hiding the pin still leave a way back.
  const focusedPlace = places.find(({ slug }) => slug === place);
  const focusedContent = focusedPlace
    ? resolveContent(focusedPlace, locale, destination.defaultLocale)
    : null;
  const emptyText =
    savedOnly && savedCount === 0
      ? t("places.noFavorites")
      : t("places.noMatch");
  const showEmpty =
    (savedOnly || query.trim() !== "" || kind !== null) && shown.length === 0;
  return (
    <>
      <OfflineHint visible={state.offline} />
      <widget.PlacesMap
        {...MAP_AREAS[destinationId]}
        t={t}
        whereIAm={whereIAm}
        header={
          <>
            <PlacesTop
              title={t("widgets.places.mapTitle")}
              view="map"
              kind={kind}
              saved={savedOnly}
              searchQuery={query}
            />
            {focusedPlace && focusedContent ? (
              <MapBackLink
                locale={locale}
                slug={focusedPlace.slug}
                label={t("places.backToPlace", { name: focusedContent.name })}
                badge={
                  focusedContent.isFallback ? (
                    <ShowingOriginalBadge locale={focusedContent.locale} />
                  ) : null
                }
              />
            ) : null}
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
            {showEmpty ? (
              <View
                style={{
                  gap: tokens.spacing.sm,
                  paddingHorizontal: tokens.spacing.lg,
                  paddingBottom: tokens.spacing.md,
                }}
              >
                <Text
                  variant="bodySmall"
                  accessibilityLiveRegion="polite"
                  style={{ color: tokens.colors.textMuted }}
                >
                  {emptyText}
                </Text>
                <Button
                  variant="secondary"
                  label={t("places.clear")}
                  onPress={() => {
                    resetQuery();
                    clearFilters();
                  }}
                />
              </View>
            ) : null}
          </>
        }
        // Only a place of the guide, and only while its kind is shown.
        focus={shown.find(({ slug }) => slug === place)?.slug}
        drawing={
          drawn ? (
            <StillMap
              map={drawn}
              name={destination.name}
              places={shown}
              defaultLocale={destination.defaultLocale}
            />
          ) : undefined
        }
        places={filtered.map(({ place, name, summary, kind: category }) => ({
          slug: place.slug,
          name,
          summary,
          category,
          categoryId: place.category,
          location: place.location,
        }))}
        onOpenPlace={(slug) => router.push(`/${locale}/places/${slug}`)}
      />
    </>
  );
}
