import {
  Card,
  Heading,
  hoverFeedback,
  MIN_HIT_TARGET,
  Text,
  useTheme,
} from "@guia-la/ui";
import { Platform, Pressable } from "react-native";

import type { Translate } from "./tides-panel";

/**
 * The way to the app's weather page. The widget may not import app code, so
 * the host says where the page is.
 */
export interface WeatherLink {
  /** The page's address in the visitor's language. */
  href: string;
  /** Opens the page in a phone app, which has no anchors. */
  onOpen: () => void;
}

/**
 * A pointer to the weather page (issue #228), beside the tides. It takes no
 * forecast, so it can never show an old or a wrong value.
 */
export function WeatherCard({
  t,
  weather,
}: {
  t: Translate;
  weather: WeatherLink;
}) {
  const { tokens } = useTheme();
  const target =
    Platform.OS === "web"
      ? { href: weather.href }
      : { onPress: weather.onOpen };
  return (
    <Card style={{ gap: tokens.spacing.xs }}>
      <Heading level={2} size={3}>
        {t("widgets.tides.weather.title")}
      </Heading>
      <Pressable
        role="link"
        {...target}
        {...hoverFeedback("link")}
        style={{ justifyContent: "center", minHeight: MIN_HIT_TARGET }}
      >
        <Text
          variant="label"
          style={{
            color: tokens.colors.primary,
            textDecorationLine: "underline",
          }}
        >
          {t("widgets.tides.weather.link")}
        </Text>
      </Pressable>
    </Card>
  );
}
