import { Link, type Href } from "expo-router";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale, Place, PlacePhoto } from "@guia-la/core";
import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

/**
 * Photos are files of the site (D-30 d), so only the website has them. The
 * phone apps show none until they are built with the site's address. That is
 * why plain img elements are enough here: they are in the exported page, and
 * the browser waits with the ones far down.
 */
function photosOf(place: Place): PlacePhoto[] {
  return Platform.OS === "web" ? (place.photos ?? []) : [];
}

const photoPath = (photo: PlacePhoto) => `/photos/${photo.file}`;

/** The description in the visitor's language, else in one there is. */
function describe(photo: PlacePhoto, locale: Locale, defaultLocale: Locale) {
  const { alt } = photo;
  return alt[locale] ?? alt[defaultLocale] ?? Object.values(alt)[0] ?? "";
}

/** The address of a place's first photo, or null when it has none here. */
export function coverUri(place: Place): string | null {
  const [cover] = photosOf(place);
  return cover ? photoPath(cover) : null;
}

/** Width over height of the photo at the top of a place's page. */
const TOP_RATIO = 1.05;

/**
 * A place's photos at the top of its page, side by side: a swipe shows the
 * next one. Each has its description and who took it.
 */
export function PlacePhotos({
  place,
  defaultLocale,
}: {
  place: Place;
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;
  const photos = photosOf(place);
  if (photos.length === 0) return null;
  const pill = {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  };
  return (
    <ScrollView
      testID="place-photos"
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      // The arrow keys move a strip that has the focus.
      {...(photos.length > 1 ? { tabIndex: 0 as const } : {})}
      style={{
        backgroundColor: colors.surface,
        borderBottomLeftRadius: radius.xl,
        borderBottomRightRadius: radius.xl,
      }}
    >
      {photos.map((photo, index) => {
        const { credit, license, sourceUrl, width, height } = photo;
        const caption = (
          <Text variant="caption" style={{ color: colors.onBar }}>
            {t("places.photoCredit", { credit, license })}
          </Text>
        );
        return (
          <View key={photo.file} style={{ width: "100%", flexShrink: 0 }}>
            <img
              src={photoPath(photo)}
              alt={describe(photo, i18n.language as Locale, defaultLocale)}
              loading={index === 0 ? "eager" : "lazy"}
              // Its room is kept before it arrives, so the text stays put.
              width={width}
              height={height}
              style={{
                display: "block",
                width: "100%",
                height: "auto",
                aspectRatio: TOP_RATIO,
                objectFit: "cover",
              }}
            />
            <View
              style={{
                position: "absolute",
                left: spacing.lg,
                right: spacing.lg,
                bottom: spacing.md,
                flexDirection: "row",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: spacing.sm,
              }}
            >
              {sourceUrl === undefined ? (
                <View
                  style={{
                    ...pill,
                    flexShrink: 1,
                    backgroundColor: colors.bar,
                  }}
                >
                  {caption}
                </View>
              ) : (
                <Link href={sourceUrl as Href} asChild>
                  <Pressable
                    style={{
                      ...pill,
                      flexShrink: 1,
                      minHeight: MIN_HIT_TARGET,
                      justifyContent: "center",
                      backgroundColor: colors.bar,
                    }}
                  >
                    {caption}
                  </Pressable>
                </Link>
              )}
              {photos.length > 1 ? (
                <View style={{ ...pill, backgroundColor: colors.onBar }}>
                  <Text variant="caption" style={{ color: colors.bar }}>
                    {t("places.photoOf", {
                      n: index + 1,
                      total: photos.length,
                    })}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}
