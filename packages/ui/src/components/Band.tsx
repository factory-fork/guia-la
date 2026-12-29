import { View, type ViewProps } from "react-native";

import { useTheme } from "../theme/ThemeProvider";
import { Text, type TextProps } from "./Text";

/**
 * The dark band under a page's drawing (issue #226): what a visitor came for,
 * large. Text on it takes the color `onBar`, or `next` for one thing.
 */
export function Band({ style, ...props }: ViewProps) {
  const { tokens } = useTheme();
  return (
    <View
      {...props}
      style={[
        {
          gap: tokens.spacing.xs,
          paddingHorizontal: tokens.spacing.lg,
          paddingTop: tokens.spacing.xs,
          paddingBottom: tokens.spacing.xl,
          backgroundColor: tokens.colors.bar,
          borderBottomLeftRadius: tokens.radius.xl,
          borderBottomRightRadius: tokens.radius.xl,
        },
        style,
      ]}
    />
  );
}

/** The one time a band is about. */
export function BandTime({ style, ...props }: TextProps) {
  const { tokens } = useTheme();
  return (
    <Text
      {...props}
      style={[
        {
          color: tokens.colors.onBar,
          fontSize: 72,
          lineHeight: 76,
          fontWeight: "700",
          letterSpacing: -3,
        },
        style,
      ]}
    />
  );
}
