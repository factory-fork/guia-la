import { Link, type Href } from "expo-router";
import { Pressable } from "react-native";

import { MIN_HIT_TARGET, useTheme, hoverFeedback } from "@guia-la/ui";

import { Icon } from "@/components/icon";

/** The way back, as a round button that stands out on a picture. */
export function BackButton({ href, label }: { href: string; label: string }) {
  const { tokens } = useTheme();
  const { colors, radius } = tokens;
  return (
    <Link href={href as Href} asChild>
      <Pressable
        testID="page-back"
        {...hoverFeedback("card")}
        accessibilityLabel={label}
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
  );
}
