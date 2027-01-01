import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import {
  FitColumn,
  hoverFeedback,
  marks,
  MIN_HIT_TARGET,
  placesMarks,
  Text,
  useTheme,
} from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { Picture } from "@/components/picture";
import { spotOn, type DrawnMap } from "@/data/destination-art";

const DOT = 32;
/** A dot by the edge moves in this far: half a dot on a 320 px screen. */
const EDGE = 0.05;

/**
 * The drawn map with a dot for each place on it (D-30 e): what stands in for
 * the street map when that can't load. It is one of the app's own files, so
 * it is there without a signal. Two places close to each other may cover each
 * other here, so a list of them always goes with it.
 */
export function StillMap({
  map,
  name,
  places,
  defaultLocale,
  eager = true,
  lit,
  linked = true,
  repeated = false,
}: {
  map: DrawnMap;
  /** The destination's name. */
  name: string;
  places: readonly Place[];
  defaultLocale: Locale;
  /** Off where a phone hides the map, so it loads nothing there. */
  eager?: boolean;
  /** The slugs of the places whose dots stand out. */
  lit?: readonly (string | undefined)[];
  /** Off while the dots are only a picture beside a list of the places. */
  linked?: boolean;
  /**
   * On where a list on the same page already links to every place: the dots
   * then answer a mouse and a finger, and nobody tabs to or hears them twice.
   */
  repeated?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;
  const locale = i18n.language as Locale;
  return (
    <View {...placesMarks.still} testID="still-map" style={{ width: "100%" }}>
      {/* From a tablet on, no taller than the window. */}
      <FitColumn
        {...placesMarks.drawing}
        ratio={map.ratio}
        style={{ width: "100%", aspectRatio: map.ratio }}
      >
        <Picture
          source={map.drawing}
          alt={t("home.map", { destination: name })}
          eager={eager}
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
        {places.map((place) => {
          const spot = spotOn(map, place.location);
          if (!spot) return null;
          const where = {
            position: "absolute",
            left: `${Math.min(1 - EDGE, Math.max(EDGE, spot.x)) * 100}%`,
            top: `${spot.y * 100}%`,
            width: MIN_HIT_TARGET,
            height: MIN_HIT_TARGET,
            marginLeft: -MIN_HIT_TARGET / 2,
            marginTop: -MIN_HIT_TARGET / 2,
            alignItems: "center",
            justifyContent: "center",
            zIndex: lit?.includes(place.slug) ? 1 : undefined,
          } as const;
          const dot = (
            <View
              // The feedback is on the dot, not on the link around it: a filter
              // there would put the dot back under its neighbor's target.
              {...(linked
                ? marks(placesMarks.pin, hoverFeedback("card"))
                : placesMarks.pin)}
              style={{
                // Every dot is over every link's 44 px (layoutCss takes the
                // links' own levels away), so near dots each keep their own.
                zIndex: lit?.includes(place.slug) ? 2 : 1,
                transform: lit?.includes(place.slug)
                  ? [{ scale: 1.4 }]
                  : undefined,
                width: DOT,
                height: DOT,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: radius.full,
                borderWidth: 2,
                borderColor: colors.onBar,
                backgroundColor: tokens.kinds[place.category].background,
              }}
            >
              <Icon
                name={place.category}
                color={tokens.kinds[place.category].foreground}
                size={18}
              />
            </View>
          );
          return linked ? (
            <Link
              key={place.id}
              href={`/${locale}/places/${place.slug}` as Href}
              asChild
            >
              <Pressable
                testID={`dot-${place.slug}`}
                {...(repeated ? { "aria-hidden": true, tabIndex: -1 } : {})}
                accessibilityLabel={
                  resolveContent(place, locale, defaultLocale).name
                }
                style={where}
              >
                {dot}
              </Pressable>
            </Link>
          ) : (
            <View
              key={place.id}
              testID={`dot-${place.slug}`}
              aria-hidden
              style={where}
            >
              {dot}
            </View>
          );
        })}
      </FitColumn>
      <Text
        variant="caption"
        style={{
          color: colors.textMuted,
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
        }}
      >
        {t("home.mapCredit", { credit: map.credit })}
      </Text>
    </View>
  );
}

/** Where the window of a close-up may sit, so it stays on the drawing. */
const MIDDLE = 0.23;
const WINDOW = 200;

/** The part of the drawn map around one place, with the place marked. */
export function PlaceOnMap({
  map,
  name,
  place,
}: {
  map: DrawnMap;
  name: string;
  place: Place;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius } = tokens;
  const spot = spotOn(map, place.location);
  if (!spot) return null;
  const middle = Math.min(1 - MIDDLE, Math.max(MIDDLE, spot.y));
  return (
    <View
      testID="place-on-map"
      style={{ height: WINDOW, borderRadius: radius.xl, overflow: "hidden" }}
    >
      <View
        style={{
          width: "100%",
          aspectRatio: map.ratio,
          // Margins count in parts of the width, as the drawing's height does.
          marginTop: `${(-middle / map.ratio) * 100}%`,
          top: WINDOW / 2,
        }}
      >
        <Picture
          source={map.drawing}
          alt={t("home.map", { destination: name })}
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
        <View
          style={{
            position: "absolute",
            left: `${spot.x * 100}%`,
            top: `${spot.y * 100}%`,
            width: DOT,
            height: DOT,
            marginLeft: -DOT / 2,
            marginTop: -DOT / 2,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radius.full,
            borderWidth: 2,
            borderColor: colors.onBar,
            backgroundColor: tokens.kinds[place.category].background,
          }}
        >
          <Icon
            name={place.category}
            color={tokens.kinds[place.category].foreground}
            size={18}
          />
        </View>
      </View>
    </View>
  );
}
