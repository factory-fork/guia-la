import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, View, type ViewProps } from "react-native";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import { cardRing, Heading, hoverFeedback, Text, useTheme } from "@guia-la/ui";

import { FavoriteButton } from "@/components/favorite-button";
import {
  MachineTranslatedBadge,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { KindBadge } from "@/components/kind-badge";
import { Picture } from "@/components/picture";
import { coverUri } from "@/components/place-photos";
import { KIND_DRAWINGS } from "@/data/destination-art";
import { useCardMovement, type CardMove } from "@/hooks/use-card-movement";
import type { Drawn } from "@/lib/card-movement";
import { placeRowLinkAccessibilityLabel } from "@/lib/place-row-link-accessibility";

const LARGE = 260;
const SMALL = 96;

/**
 * A place in the list: one link, with its photo or the drawing of its kind,
 * and an optional favorite toggle as a sibling (never nested inside the link).
 * One card of a list is large, the one the visitor scrolled to, and the others
 * are strips. A switch keeps the link and the picture, so focus stays and the
 * photo does not flash. On the web the two cards of a switch move from one
 * layout to the other (issue #284) when the list asks for it; otherwise, and
 * on a phone, the change is at once. Text sits on a plain color, never on the
 * picture, so any photo leaves it readable.
 */
export function PlaceCard({
  place,
  defaultLocale,
  kind,
  large,
  saved = false,
  onToggleFavorite,
  onLayout,
  onFocus,
  onBlur,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  move,
  register,
  width,
}: Pick<
  ViewProps,
  | "onLayout"
  | "onFocus"
  | "onBlur"
  | "onPointerEnter"
  | "onPointerMove"
  | "onPointerLeave"
> & {
  place: Place;
  defaultLocale: Locale;
  /** The name of its kind, in the page's language. */
  kind: string | undefined;
  large: boolean;
  saved?: boolean;
  onToggleFavorite?: () => void;
  /** Set when the card is to move to its layout instead of changing at once. */
  move?: CardMove;
  /** The list asks how the card is drawn. */
  register?: (read: () => Drawn | null) => void;
  /** Width of the cards' box. Another one ends a movement at once. */
  width?: number;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const { card, text } = useCardMovement({
    large,
    move,
    register,
    width,
    gap: spacing.xs,
  });
  // A card that is closing keeps its summary for the movement. Until the
  // movement starts it is not shown and takes no room. All that time it is
  // hidden from assistive technology too: what is not shown must not be
  // read in the name of the link.
  const closing = move !== undefined && !large;
  const locale = i18n.language as Locale;
  const content = resolveContent(place, locale, defaultLocale);
  const markers = [
    ...(content.isFallback
      ? [t("common.showingOriginal", { locale: content.locale })]
      : []),
    ...(content.machineTranslated ? [t("common.machineTranslated")] : []),
  ];
  return (
    <View
      ref={card}
      {...cardRing}
      onLayout={onLayout}
      onFocus={onFocus}
      onBlur={onBlur}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      style={{
        marginHorizontal: large ? 0 : spacing.sm,
        borderRadius: large ? radius.xl : radius.lg,
        overflow: "hidden",
        backgroundColor: colors.bar,
      }}
    >
      <Link href={`/${locale}/places/${place.slug}` as Href} asChild>
        <Pressable
          testID={`place-${place.slug}`}
          {...hoverFeedback("card")}
          // On web the name is the text itself (WCAG 2.5.3); native reads
          // everything the card shows from one label.
          accessibilityLabel={placeRowLinkAccessibilityLabel(Platform.OS, {
            title: content.name,
            category: kind,
            markers: large ? [content.summary, ...markers] : markers,
          })}
          style={{
            flexDirection: large ? "column" : "row-reverse",
          }}
        >
          <Picture
            source={coverUri(place) ?? KIND_DRAWINGS[place.category]}
            alt=""
            eager={large}
            style={
              large
                ? { width: "100%", height: LARGE }
                : { width: "34%", height: "100%", minHeight: SMALL }
            }
          />
          <View
            ref={text}
            style={{
              flex: large ? undefined : 1,
              justifyContent: "center",
              gap: spacing.xs,
              padding: spacing.lg,
            }}
          >
            <Heading level={large ? 2 : 3} style={{ color: colors.onBar }}>
              {content.name}
            </Heading>
            {kind ? <KindBadge category={place.category} label={kind} /> : null}
            {large || closing ? (
              <Text
                testID={`summary-${place.slug}`}
                variant="body"
                aria-hidden={closing ? true : undefined}
                style={
                  large
                    ? { color: colors.onBar }
                    : { color: colors.onBar, position: "absolute", opacity: 0 }
                }
              >
                {content.summary}
              </Text>
            ) : null}
            {markers.length > 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: spacing.xs,
                }}
              >
                {content.isFallback ? (
                  <ShowingOriginalBadge locale={content.locale} />
                ) : null}
                {content.machineTranslated ? <MachineTranslatedBadge /> : null}
              </View>
            ) : null}
          </View>
        </Pressable>
      </Link>
      {onToggleFavorite ? (
        <View
          style={{
            position: "absolute",
            top: spacing.xs,
            right: spacing.xs,
          }}
        >
          <FavoriteButton
            testID={`favorite-${place.slug}`}
            placeName={content.name}
            saved={saved}
            onToggle={onToggleFavorite}
          />
        </View>
      ) : null}
    </View>
  );
}
