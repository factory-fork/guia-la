import {
  externalMapLinks,
  openFreeMapLiberty,
  type BBox,
  type LatLng,
  type MapViewProps,
} from "@guia-la/map";
import { Button, Heading, Text, useTheme } from "@guia-la/ui";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";

// The map library is about 300 kB compressed. It loads when this screen
// opens, so the rest of the guide stays quick on a slow connection.
const MapView = lazy(async () => {
  try {
    return { default: (await import("@guia-la/map/src/map")).MapView };
  } catch {
    // The signal dropped on the way: show the list of places instead.
    return { default: NoMapView };
  }
});

function NoMapView({ onMapUnavailable }: MapViewProps) {
  useEffect(() => onMapUnavailable?.(), [onMapUnavailable]);
  return null;
}

export interface MapPlace {
  slug: string;
  name: string;
  category?: string;
  summary?: string;
  location: LatLng;
}

/** Close enough to tell a place from its neighbors. */
const FOCUS_ZOOM = 15;

export interface PlacesMapProps {
  places: readonly MapPlace[];
  center: LatLng;
  zoom: number;
  bounds: BBox;
  t: (key: string, options?: Record<string, string | number>) => string;
  onOpenPlace: (slug: string) => void;
  /** The top of the page, with its one h1. */
  header?: ReactNode;
  /** The place to open on, by its slug. */
  focus?: string;
  /** A drawn map of the same places, for when the street map can't be. */
  drawing?: ReactNode;
}

/** Hands the place to the visitor's own maps app; nothing is sent before. */
export function openInMapsApp(
  place: Pick<MapPlace, "name" | "location">,
): void {
  const links = externalMapLinks({
    position: place.location,
    label: place.name,
  });
  const url = Platform.select({
    ios: links.apple,
    android: links.geo,
    default: links.google,
  });
  void Linking.openURL(url).catch(() => {});
}

/**
 * Every place on one map. A pin opens a card with the place's name, so a
 * visitor can look around before leaving the map. Where no map can be drawn
 * the same places are listed instead, each with the same two actions.
 */
export function PlacesMap({
  places,
  center,
  zoom,
  bounds,
  t,
  onOpenPlace,
  header,
  focus,
  drawing,
}: PlacesMapProps) {
  const { tokens } = useTheme();
  const [selected, setSelected] = useState<string>();
  const [tilesDown, setTilesDown] = useState(false);
  const [blank, setBlank] = useState(false);
  const [noMap, setNoMap] = useState(false);
  // The static export and the first render hold no map: there is no canvas
  // to draw on until the page is open.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  // The address may name the place only once the page is open.
  useEffect(() => {
    if (focus !== undefined) setSelected(focus);
  }, [focus]);
  const focused = places.find(({ slug }) => slug === focus);

  const place = places.find(({ slug }) => slug === selected);
  const actions = (target: MapPlace) => (
    <View
      style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.sm }}
    >
      <Button
        label={t("widgets.places.open")}
        accessibilityLabel={`${t("widgets.places.open")}: ${target.name}`}
        onPress={() => onOpenPlace(target.slug)}
      />
      <Button
        variant="secondary"
        label={t("widgets.places.directions")}
        accessibilityLabel={`${t("widgets.places.directions")}: ${target.name}`}
        onPress={() => openInMapsApp(target)}
      />
    </View>
  );

  if (noMap || (blank && drawing)) {
    return (
      <ScrollView testID="places-map-list">
        {header}
        <View style={{ gap: tokens.spacing.lg, padding: tokens.spacing.lg }}>
          <Text accessibilityLiveRegion="polite">
            {t(
              noMap
                ? "widgets.places.mapUnavailable"
                : "widgets.places.mapDrawn",
            )}
          </Text>
          {noMap ? null : (
            <Button
              variant="secondary"
              label={t("widgets.places.mapRetry")}
              accessibilityLabel={t("widgets.places.mapRetry")}
              onPress={() => {
                setTilesDown(false);
                setBlank(false);
              }}
            />
          )}
        </View>
        {drawing}
        <View style={{ gap: tokens.spacing.lg, padding: tokens.spacing.lg }}>
          {places.map((item) => (
            <View key={item.slug} style={{ gap: tokens.spacing.sm }}>
              <Heading level={2}>{item.name}</Heading>
              {actions(item)}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }

  return (
    // A chosen place's card may need more room than a small phone has left.
    <ScrollView testID="places-map" contentContainerStyle={{ flexGrow: 1 }}>
      {header}
      <View
        style={{
          paddingHorizontal: tokens.spacing.lg,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <Text
          variant="bodySmall"
          accessibilityLiveRegion="polite"
          style={{ color: tokens.colors.textMuted }}
        >
          {t(
            tilesDown ? "widgets.places.mapOffline" : "widgets.places.mapHint",
          )}
        </Text>
      </View>
      <View
        role="region"
        aria-label={t("widgets.places.mapLabel", { count: places.length })}
        style={{
          flexGrow: 1,
          minHeight: 280,
          backgroundColor: tokens.colors.surface,
        }}
      >
        {open ? (
          <View style={{ position: "absolute", inset: 0 }}>
            <Suspense fallback={null}>
              <MapView
                mode="interactive"
                tiles={openFreeMapLiberty}
                center={focused?.location ?? center}
                zoom={focused ? FOCUS_ZOOM : zoom}
                bounds={bounds}
                markers={places.map(({ slug, name, location }) => ({
                  id: slug,
                  position: location,
                  label: name,
                }))}
                selectedId={selected}
                onMarkerPress={setSelected}
                onTilesUnavailable={() => setTilesDown(true)}
                onMapBlank={() => setBlank(true)}
                onMapUnavailable={() => setNoMap(true)}
              />
            </Suspense>
          </View>
        ) : null}
      </View>
      {place ? (
        <View
          testID="places-map-card"
          accessibilityLiveRegion="polite"
          style={{
            gap: tokens.spacing.sm,
            padding: tokens.spacing.lg,
            backgroundColor: tokens.colors.background,
            borderTopWidth: 1,
            borderTopColor: tokens.colors.border,
          }}
        >
          <Heading level={2}>{place.name}</Heading>
          {place.category ? (
            <Text
              variant="bodySmall"
              style={{ color: tokens.colors.textMuted }}
            >
              {place.category}
            </Text>
          ) : null}
          {place.summary ? <Text>{place.summary}</Text> : null}
          {actions(place)}
        </View>
      ) : null}
    </ScrollView>
  );
}
