import { Link, type Href } from "expo-router";
import { Pressable, View } from "react-native";

import type { Locale } from "@guia-la/core";
import { Heading, MIN_HIT_TARGET, useTheme } from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { LanguageLink } from "@/components/language-link";
import { Picture } from "@/components/picture";
import type { Drawing } from "@/data/destination-art";

/** Width over height of the page drawings (assets/art). */
const RATIO = 390 / 296;

/**
 * The top of a page: its title and language over a drawing, which ends in the
 * color of the dark band under it. A destination without a drawing gets the
 * same line on the page's own background.
 */
export function PageHero({
  title,
  drawing,
  locale,
  back,
}: {
  title: string;
  drawing: Drawing | undefined;
  locale: Locale;
  /** The way back, on a page that the bottom bar doesn't open. */
  back?: { href: string; label: string };
}) {
  const { tokens } = useTheme();
  const { spacing, colors, radius } = tokens;
  return (
    <View
      testID="page-hero"
      style={drawing ? { width: "100%", aspectRatio: RATIO } : null}
    >
      {drawing ? (
        <Picture
          source={drawing}
          alt=""
          eager
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
      ) : null}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
          padding: spacing.lg,
        }}
      >
        {back ? (
          <Link href={back.href as Href} asChild>
            <Pressable
              testID="page-back"
              accessibilityLabel={back.label}
              style={{
                width: MIN_HIT_TARGET,
                height: MIN_HIT_TARGET,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: radius.full,
                backgroundColor: colors.onBar,
              }}
            >
              <Icon name="back" color={colors.bar} />
            </Pressable>
          </Link>
        ) : null}
        <Heading
          level={1}
          style={{ flex: 1, ...(drawing && { color: colors.bar }) }}
        >
          {title}
        </Heading>
        <LanguageLink locale={locale} />
      </View>
    </View>
  );
}
