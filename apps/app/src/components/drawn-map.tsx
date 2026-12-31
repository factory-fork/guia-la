import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import { Text, useTheme, hoverFeedback, roundedWide } from "@guia-la/ui";

import { Picture } from "@/components/picture";
import { coverUri } from "@/components/place-photos";
import {
  KIND_DRAWINGS,
  spotOn,
  type DrawnMap as Map,
} from "@/data/destination-art";

const PIN = 52;
const PIN_ROOM = 120;
/** This near an edge, a name grows inward from its pin and not both ways. */
const EDGE = 0.25;
/** A pin by the shore moves in this far: half a pin on a 320 px screen. */
const SHORE = 0.085;
/** Pins closer than this part of the map's width would cover each other. */
const PIN_GAP = 0.3;
const MOST_PINS = 4;

/** The places that get a pin: beaches, with room between them. */
export function pinned(map: Map, places: readonly Place[]) {
  const pins: { place: Place; x: number; y: number }[] = [];
  for (const place of places) {
    const spot =
      place.category === "beach" ? spotOn(map, place.location) : null;
    // The title is over the top of the drawing, and it fades out at the end.
    if (!spot || spot.y < 0.24 || spot.y > 0.86) continue;
    const clear = pins.every(
      ({ x, y }) => Math.hypot(x - spot.x, (y - spot.y) / map.ratio) >= PIN_GAP,
    );
    if (clear) pins.push({ place, ...spot });
    if (pins.length === MOST_PINS) break;
  }
  return pins;
}

/** The island as we draw it, with a few beaches to start from. */
export function DrawnMap({
  map,
  name,
  places,
  defaultLocale,
}: {
  map: Map;
  name: string;
  places: readonly Place[];
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const pier = map.pier ? spotOn(map, map.pier) : null;
  return (
    <View
      testID="drawn-map"
      {...roundedWide}
      style={{ width: "100%", aspectRatio: map.ratio }}
    >
      <Picture
        source={map.drawing}

        alt={t("home.map", { destination: name })}
        eager
        style={{ position: "absolute", width: "100%", height: "100%" }}
      />
      {pier ? (
        <Text
          variant="label"
          style={{
            position: "absolute",
            left: `${pier.x * 100}%`,
            top: `${pier.y * 100}%`,
            marginLeft: 12,
            marginTop: -4,
            color: tokens.colors.onBar,
          }}
        >
          {t("home.pier")}
        </Text>
      ) : null}
      {pinned(map, places).map(({ place, x, y }) => {
        const title = resolveContent(place, locale, defaultLocale).name;
        const side =
          x < EDGE
            ? ({ alignItems: "flex-start", marginLeft: -PIN / 2 } as const)
            : x > 1 - EDGE
              ? ({
                  alignItems: "flex-end",
                  marginLeft: PIN / 2 - PIN_ROOM,
                } as const)
              : ({ alignItems: "center", marginLeft: -PIN_ROOM / 2 } as const);
        return (
          <Link
            key={place.id}
            href={`/${locale}/places/${place.slug}` as Href}
            asChild
          >
            <Pressable
              testID={`pin-${place.slug}`}
              {...hoverFeedback("card")}
              style={{
                position: "absolute",
                left: `${Math.min(1 - SHORE, Math.max(SHORE, x)) * 100}%`,
                top: `${y * 100}%`,
                width: PIN_ROOM,
                marginTop: -PIN - 14,
                ...side,
              }}
            >
              <Picture
                source={coverUri(place) ?? KIND_DRAWINGS[place.category]}

                alt=""
                style={{
                  width: PIN,
                  height: PIN,
                  borderRadius: PIN / 2,
                  borderWidth: 3,
                  borderColor: tokens.colors.onBar,
                }}
              />
              <View
                style={{
                  marginTop: -7,
                  maxWidth: PIN_ROOM,
                  paddingHorizontal: 10,
                  paddingVertical: 3,
                  borderRadius: tokens.radius.md,
                  backgroundColor: tokens.colors.onBar,
                }}
              >
                <Text
                  variant="caption"
                  numberOfLines={2}
                  style={{
                    color: tokens.colors.bar,
                    fontWeight: "700",
                    textAlign: "center",
                  }}
                >
                  {title}
                </Text>
              </View>
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
}
