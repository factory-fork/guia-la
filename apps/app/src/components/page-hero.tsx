import { View } from "react-native";

import type { Locale } from "@guia-la/core";
import { Heading, useTheme, heroMark, PhoneOnly } from "@guia-la/ui";

import { BackButton } from "@/components/back-button";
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
  sheet = false,
}: {
  title: string;
  drawing: Drawing | undefined;
  locale: Locale;
  /** The way back, on a page that the bottom bar doesn't open. */
  back?: { href: string; label: string };
  /** The page itself comes up over the drawing's end, with round corners. */
  sheet?: boolean;
}) {
  const { tokens } = useTheme();
  const { spacing, colors, radius } = tokens;
  return (
    <View
      testID="page-hero"
      {...heroMark}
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
      {drawing && sheet ? (
        // From medium the drawing stands alone, with no page coming up over it.
        <PhoneOnly
          style={{
            position: "absolute",
            bottom: 0,
            width: "100%",
            height: radius.xl,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            backgroundColor: colors.background,
          }}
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
        {back ? <BackButton {...back} /> : null}
        <Heading
          level={1}
          style={{ flex: 1, ...(drawing && { color: colors.bar }) }}
        >
          {title}
        </Heading>
        <LanguageLink locale={locale} variant="link" />
      </View>
    </View>
  );
}
