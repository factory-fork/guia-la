import { Image, type ImageStyle } from "expo-image";
import type { CSSProperties } from "react";
import { Platform } from "react-native";

import type { Drawing } from "@/data/destination-art";

/**
 * A drawing or a photo at a size of its own. The website gets a plain img:
 * expo-image adds its picture only once the page's code runs, so the exported
 * page would have none. Phones need expo-image, which can draw an SVG.
 */
export function Picture({
  source,
  alt,
  style,
  fit = "cover",
  eager = false,
}: {
  source: Drawing;
  /** Empty when the text beside it says the same. */
  alt: string;
  style: ImageStyle & CSSProperties;
  fit?: "cover" | "fill";
  /** For what is on the first screen; the browser waits with the others. */
  eager?: boolean;
}) {
  if (Platform.OS === "ios" || Platform.OS === "android") {
    return (
      <Image
        source={source}
        alt={alt}
        accessible={alt !== ""}
        contentFit={fit}
        style={style as ImageStyle}
      />
    );
  }
  const uri = typeof source === "object" ? source.uri : String(source);
  return (
    <img
      src={uri}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      style={{
        display: "block",
        boxSizing: "border-box",
        borderStyle: "solid",
        borderWidth: 0,
        objectFit: fit,
        ...style,
      }}
    />
  );
}
